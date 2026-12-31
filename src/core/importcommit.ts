import type { Book } from '../types/model.ts';
import type { ImportPlan } from './importplan.ts';
import type { Intent, Plan, RecordBook } from './bookplan.ts';
import { canonical, capture, planCommit, receipt, versionOf } from './bookplan.ts';
import { admit, publish, receive, state } from './bookstate.ts';
import { emit } from './events.ts';
import { epoch, notifyCommit, schedule, track, result } from './bookqueue.ts';
import { isLoose } from './sources.ts';
import { storedReadingPosKey } from './readingPositions.ts';
import { books } from './books.ts';
import { isFrozen, storage } from './store.ts';
import { commitPageRemoval } from './booktransaction.ts';
import type { TransactionReceipt } from './booktransaction.ts';
import { LibraryError } from './library.ts';
import { print } from './merge.ts';
import { observeSource, reuseRefresh } from './refresh.ts';

export function bindingGuard(book: Book) {
  const refs = book.sources.map(observeSource);
  return () =>
    books.get(book.id) === book &&
    book.sources.length === refs.length &&
    refs.every(({ source, valid }, i) => book.sources[i] === source && valid());
}
export function importSnapshot(target?: Book) {
  const revision = target && state(target).base?.revision,
    token = epoch(),
    bound = target && bindingGuard(target),
    before = target && capture(target),
    stamp = print(before).s;
  return {
    target,
    before,
    revision,
    token,
    valid: () =>
      !target || (bound!() && state(target).base?.revision === revision && print(capture(target)).s === stamp),
  };
}
export type ImportSnapshot = ReturnType<typeof importSnapshot>;

export function receiveRefs(changed: readonly RecordBook[]) {
  for (const record of changed) {
    const v = books.get(record.id),
      keys = v ? receive(v, canonical(record), versionOf(record)) : [];
    if (v && keys.length) emit('synced', v, keys);
  }
}

export async function commitImport(
  snapshot: ImportSnapshot,
  plan: ImportPlan,
  check: () => void = () => {},
  refresh = false,
) {
  const { target, revision, token, before } = snapshot,
    { book, thumbs, pos, removed, refs } = plan,
    { id } = book;
  return schedule([id, ...(refs?.keys() ?? [])], async (submit) => {
    const current = () => !isFrozen() && token === epoch() && books.get(id) === target;
    if (!current() || !snapshot.valid()) return 'conflict';
    const base = target && state(target).base;
    if (target && !base) return 'conflict';
    const keys = refresh ? ['pages', 'parked', 'sources', 'folderTime', 'ordered', 'shuffleRevision'] : undefined;
    const sent: Intent = {
      mine: capture(book, keys),
      keys,
      edits: [],
      instance: base?.instance ?? crypto.randomUUID(),
    };
    let planned: Plan | undefined,
      tx: TransactionReceipt | undefined,
      changed: RecordBook[] = [];
    const prepare = (raw?: RecordBook) => {
      planned = undefined;
      if (!current() || !snapshot.valid() || (raw && versionOf(raw).revision !== revision)) return;
      planned = planCommit(base, sent, raw, Date.now());
      return planned.status === 'committed' ? planned.value : undefined;
    };
    const store = storage();
    try {
      check();
      if (removed?.size) {
        const done = await commitPageRemoval(
          submit,
          [id],
          new Map([[id, [...removed.keys()]]]),
          (_, raw) => prepare(raw),
          refs && { approved: refs, gone: (ref) => ref.book === id && removed.has(ref.page) },
        );
        tx = done;
        changed = done.value;
      } else if (!target && isLoose(book)) {
        const value = prepare();
        if (!value) return 'conflict';
        const winner = await submit(() => store.library.ensureLooseAlbum(value));
        if (winner.id !== id || versionOf(winner).instance !== sent.instance) {
          if (!books.has(winner.id)) {
            const album = canonical(winner);
            admit(album, versionOf(winner));
            books.set(album.id, album);
          }
          return 'conflict';
        }
      } else if (thumbs.length || pos) {
        const expected = await store.library.readVersion(),
          raw = await store.books.get(id);
        check();
        const value = prepare(raw);
        if (!planned?.value) return 'conflict';
        const version = await submit(() =>
          store.library.commit(
            {
              books: value ? [value] : [],
              thumbs,
              userData: pos ? new Map([[storedReadingPosKey(id), JSON.stringify(pos)]]) : undefined,
            },
            expected,
          ),
        );
        tx = { version, publish: () => {} };
      } else await submit(() => store.books.update([id], (_, raw) => prepare(raw)));
    } catch (e) {
      if (e instanceof LibraryError && e.code === 'conflict') return 'conflict';
      throw e;
    }
    if (!planned?.value || !planned.version || !current()) return 'conflict';
    const { version, status } = planned;
    if (target && before) {
      publish(target, { ...sent, mine: before }, planned);
      if (refresh) reuseRefresh(target, book);
      target.sources = book.sources;
      target.pages = book.pages;
      if (book.parked) target.parked = book.parked;
      else delete target.parked;
      if ('roots' in book && book.roots && 'roots' in target) target.roots = book.roots;
    } else {
      book.updatedAt = planned.value.updatedAt;
      admit(book, version);
      books.set(id, book);
    }
    track(target ?? book, result(id, status), keys);
    receiveRefs(changed);
    tx?.publish();
    if (status === 'committed') notifyCommit({ ...receipt(id, version), library: tx?.version });
    for (const v of changed) notifyCommit({ ...receipt(v.id, versionOf(v)), library: tx?.version });
    return 'saved';
  });
}
