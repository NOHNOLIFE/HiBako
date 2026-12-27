import type { Ctx } from '../types/ctx.ts';
import type { Book, BookId, VirtualBook } from '../types/model.ts';
import type { DrainChannel, StoredBook } from '../types/storage.ts';
import type { TransactionReceipt } from './booktransaction.ts';
import { commitPageRemoval, commitRemoval } from './booktransaction.ts';
import type { DeletePlan } from './bookremoval.ts';
import { LibraryError } from './library.ts';
import type { SaveResult } from './types.ts';
import type { Intent, Plan, RecordBook } from './bookplan.ts';
import type { VirtualEdit } from './sequence.ts';
import { storage, isFrozen, registerDrainer } from './store.ts';
import { emit } from './events.ts';
import { isNewerSchema } from './normalize.ts';
import { bind } from './virtual.ts';
import { originsOf, virtualRecord } from './sequence.ts';
import { canonical, planCommit, receipt, versionOf } from './bookplan.ts';
import { admit, applyEdit, lateFields, publish, receive, rejectOrigins, snapshot, state } from './bookstate.ts';
import { print } from './merge.ts';
import { drainQueue, epoch, forgetFailure, notifyCommit, result, schedule, track } from './bookqueue.ts';
export { invalidateBookWrites, onBookCommit, onBookFlush } from './bookqueue.ts';

type BooksCtx = Pick<Ctx, 'sayKey' | 'redrawShelf' | 'on' | 'safe'>;
let ctx: BooksCtx;
export const books = new Map<BookId, Book>();
const retiring = new WeakSet<Book>();
const live = (book: Book) => books.get(book.id) === book;
const writable = (book: Book) => live(book) && !retiring.has(book);
const CHUNK = 500;
let lastWarning = 0;
function warn(background: boolean) {
  const now = Date.now();
  if (!background || now - lastWarning > 3000) ctx.sayKey('storage');
  lastWarning = now;
}
function redraw() {
  ctx.redrawShelf();
  emit('books');
}
function add(raw: RecordBook) {
  const book = canonical(raw);
  admit(book, versionOf(raw));
  books.set(book.id, book);
}
export async function load(): Promise<void> {
  try {
    for (const rec of await storage().books.getAll())
      try {
        add(rec);
      } catch (e) {
        console.warn(e);
      }
  } catch {
    ctx.sayKey('storage');
  }
}
function vanish(book: Book, gone: Set<Book>) {
  if (!live(book)) return;
  emit('removing', book, gone);
  books.delete(book.id);
  emit('removed', book, gone);
  track(book, result(book.id, 'deleted'));
}
interface Job {
  book: Book;
  sent: Intent;
  sources: Set<string>;
}
function prepare(book: Book, keys?: string[]): Job {
  const sent = snapshot(book, keys),
    sources = originsOf(sent.edits);
  if (!state(book).base && book.virtual) for (const p of virtualRecord(book).pages) sources.add(p.ref.book);
  return { book, sent, sources };
}
function failure(error: unknown, token: number) {
  if (epoch() !== token) return 'frozen';
  if (error instanceof LibraryError) {
    if (error.code === 'conflict') return 'conflict';
    if (error.code === 'stale' || error.code === 'busy' || error.code === 'frozen') return 'frozen';
  }
  return 'failed';
}
async function commit(jobs: Job[], batch: number, token: number, submit: DrainChannel): Promise<SaveResult[]> {
  const byId = new Map(jobs.map((job) => [job.book.id, job])),
    plans = new Map<string, Plan>();
  const sources = new Set(jobs.flatMap((j) => [...j.sources])),
    valid = new Set<string>();
  const refused = (status: 'failed' | 'frozen' | 'conflict', error?: unknown) =>
    jobs.map((j) => result(j.book.id, status, batch, error));
  if (epoch() !== token) return refused('frozen');
  let tx: TransactionReceipt | undefined;
  const ids = [...new Set([...sources, ...byId.keys()])];
  try {
    const edit = (id: string, raw?: StoredBook) => {
      if (token !== epoch()) throw new LibraryError('stale');
      const job = byId.get(id);
      valid.delete(id);
      if (sources.has(id) && raw && !raw.virtual && raw.id === id && !isNewerSchema(raw)) valid.add(id);
      if (!job) return;
      const { book, sent } = job;
      const plan: Plan = !live(book)
        ? { status: 'deleted' }
        : [...job.sources].some((s) => !valid.has(s))
          ? { status: 'conflict' }
          : planCommit(state(book).base, sent, raw, Date.now());
      plans.set(id, plan);
      if (plan.status === 'committed') {
        if (sources.has(id) && !plan.value?.virtual) valid.add(id);
        return plan.value;
      }
    };
    const removed = new Map<string, string[]>();
    for (const { book, sent } of jobs) {
      const names = sent.edits.flatMap((e) => (e.kind === 'remove' ? e.names : []));
      if (names.length) removed.set(book.id, names);
    }
    if (removed.size) tx = await commitPageRemoval(submit, ids, removed, edit);
    else await submit(() => storage().books.update(ids, edit));
    if (plans.size !== jobs.length) return refused('failed');
  } catch (error) {
    return refused(failure(error, token), error);
  }
  const gone = new Set<Book>(),
    sync = new Map<Book, string[]>();
  const results = jobs.map(({ book, sent }) => {
    const plan = plans.get(book.id)!;
    if (!live(book)) return result(book.id, 'deleted', batch);
    if (token !== epoch()) return result(book.id, 'frozen', batch);
    if (plan.status === 'deleted') gone.add(book);
    else if (plan.status === 'conflict' && book.virtual) {
      const missing = new Set([...originsOf(sent.edits)].filter((id) => !valid.has(id)));
      if (missing.size && rejectOrigins(book, missing)) sync.set(book, ['pages']);
    } else if (plan.replan) {
      const fields = ['pages', 'sources', 'folderTime', 'ordered', 'shuffleRevision'];
      const keys = publish(book, sent, { ...plan, value: plan.replan, keys: fields, follow: fields });
      if (keys.length) sync.set(book, keys);
    } else if (plan.value) {
      const keys = publish(book, sent, plan);
      if (keys.length) sync.set(book, keys);
    }
    const r = result(book.id, plan.status, batch);
    if (plan.status === 'committed')
      r.commit = { ...receipt(book.id, plan.version!), ...(tx && { library: tx.version }) };
    return r;
  });
  for (const r of results) if (r.commit) notifyCommit(r.commit);
  tx?.publish();
  for (const b of gone) vanish(b, gone);
  for (const [b, keys] of sync) emit('synced', b, keys);
  if (gone.size || sync.size) redraw();
  return results;
}
function save(input: Book[], keys?: string[], retry = false): Promise<SaveResult[]> {
  const list = [...new Set(input)];
  if (isFrozen()) {
    warn(retry);
    return Promise.resolve(
      list.map((b) => {
        const r = result(b.id, 'frozen');
        if (live(b)) track(b, r, keys);
        return r;
      }),
    );
  }
  const token = epoch(),
    jobs = list.filter(writable).map((b) => prepare(b, keys));
  if (!jobs.length) return Promise.resolve(list.map((b) => result(b.id, 'deleted')));
  const ids = jobs.flatMap((j) => [j.book.id, ...j.sources]);
  const run = async (submit: DrainChannel) => {
    const out = new Map<Book, SaveResult>();
    for (let i = 0; i < jobs.length; i += CHUNK) {
      const group = jobs.slice(i, i + CHUNK);
      let results = await commit(group, i / CHUNK, token, submit);
      if (retry && results.every((r) => r.status === 'failed')) results = await commit(group, i / CHUNK, token, submit);
      group.forEach(({ book, sent }, index) => {
        state(book).queue.delete(sent);
        const r = results[index];
        out.set(book, r);
        track(book, r, sent.keys);
      });
    }
    const results = list.map((b) => out.get(b) ?? result(b.id, 'deleted'));
    if (results.some((r) => r.status === 'failed' || r.status === 'conflict' || r.status === 'frozen')) warn(retry);
    return results;
  };
  return schedule(ids, run);
}
export const persist = async (book: Book, keys?: string[]): Promise<SaveResult> => (await save([book], keys))[0];
export function rolledBackMarks(book: Book, r: SaveResult) {
  if (state(book).base?.fields.get('bookmarks')?.s === print(book.bookmarks).s) forgetFailure(book, 'bookmarks', r);
}
export const persistFields = (list: Book[], keys: string[]): Promise<SaveResult[]> => save(list, keys);
export const background = (list: Book[], keys?: string[]): Promise<SaveResult[]> => save(list, keys, true);
function flushLate(book: Book) {
  if (retiring.has(book)) return;
  const keys = lateFields(book);
  if (keys.length) void background([book], keys);
}
export const drain = () => drainQueue(books, flushLate);
export function requireSaved(r: SaveResult | SaveResult[]): void {
  if ((Array.isArray(r) ? r : [r]).some((x) => !x.ok))
    throw Object.assign(new Error('book not saved'), { name: 'AbortError' });
}
export function editVirtual(book: VirtualBook, edit: VirtualEdit): Promise<SaveResult> {
  if (!writable(book)) return Promise.resolve(result(book.id, 'deleted'));
  if (isFrozen()) return Promise.resolve(result(book.id, 'frozen'));
  if (!applyEdit(book, edit)) return Promise.resolve(result(book.id, 'unchanged'));
  ctx.redrawShelf();
  return persist(book);
}
export function pull(input: string[]): Promise<void> {
  const ids = [...new Set(input)],
    initial = new Map(ids.map((id) => [id, books.get(id)])),
    token = epoch();
  return schedule(ids, async () => {
    const records = await Promise.all(
      ids.map((id) =>
        storage()
          .books.get(id)
          .catch(() => null),
      ),
    );
    if (epoch() !== token || isFrozen()) return;
    const gone = new Set<Book>(),
      sync = new Map<Book, string[]>();
    let added = false;
    const order = ids
      .map((id, i) => ({ id, rec: records[i] }))
      .sort((a, b) => Number(!!a.rec?.virtual) - Number(!!b.rec?.virtual));
    for (const { id, rec } of order) {
      const b = books.get(id);
      if (b !== initial.get(id) || rec === null || (b && !state(b).base)) continue;
      if (!rec) {
        if (b) gone.add(b);
        continue;
      }
      if (isNewerSchema(rec) || rec.id !== id) continue;
      try {
        if (!b || versionOf(rec).instance !== state(b).base?.instance) {
          add(rec);
          added = true;
          continue;
        }
        const keys = receive(b, canonical(rec), versionOf(rec));
        if (keys.length) sync.set(b, keys);
      } catch (e) {
        console.warn(e);
      }
    }
    for (const b of gone) vanish(b, gone);
    for (const [b, keys] of sync) emit('synced', b, keys);
    if (gone.size || sync.size || added) redraw();
  });
}

export function removeBooks(list: readonly Book[], approved?: DeletePlan): Promise<SaveResult[]> {
  if (isFrozen()) {
    warn(false);
    return Promise.resolve(list.map((b) => result(b.id, 'frozen')));
  }
  const targets = [...new Set(list)],
    token = epoch();
  if (targets.some((b) => !writable(b))) return Promise.resolve(targets.map((b) => result(b.id, 'conflict')));
  for (const b of targets) retiring.add(b);
  return schedule(null, async (submit) => {
    const hit = new Map(targets.filter(live).map((b) => [b.id, b]));
    if (hit.size !== targets.length) {
      for (const b of targets) retiring.delete(b);
      return targets.map((b) => result(b.id, 'conflict'));
    }
    const expected = new Map([...hit].map(([id, b]) => [id, state(b).base?.instance]));
    let tx: Awaited<ReturnType<typeof commitRemoval>>;
    try {
      if (token !== epoch()) throw new LibraryError('stale');
      tx = await commitRemoval(expected, submit, approved);
    } catch (error) {
      for (const [id, b] of hit) {
        const rec = await storage()
          .books.get(id)
          .catch(() => null);
        if (!live(b) || token !== epoch()) continue;
        if (rec === undefined && state(b).base) vanish(b, new Set([b]));
        else if (rec && !isNewerSchema(rec)) {
          if (versionOf(rec).instance !== state(b).base?.instance) add(rec);
          else {
            const keys = receive(b, canonical(rec), versionOf(rec));
            if (keys.length) emit('synced', b, keys);
          }
        }
      }
      ctx.sayKey('storage');
      redraw();
      return targets.map((b) => result(b.id, failure(error, token), 0, error));
    } finally {
      for (const b of targets) retiring.delete(b);
    }
    for (const [id, b] of hit) if (live(b)) books.delete(id);
    const plan = tx.value,
      deleted = new Map(
        plan.deleted.map((raw) => {
          const v = versionOf(raw);
          return [raw.id, { ...receipt(raw.id, { ...v, revision: v.revision + 1 }, true), library: tx.version }];
        }),
      );
    for (const next of plan.changed) {
      const b = books.get(next.id);
      if (!b) add(next);
      else {
        const keys = receive(b, canonical(next), versionOf(next));
        if (keys.length) emit('synced', b, keys);
      }
    }
    for (const b of books.values())
      if (b.virtual && state(b).edits.length && rejectOrigins(b, new Set(hit.keys()))) emit('synced', b, ['pages']);
    for (const b of hit.values()) track(b, result(b.id, 'deleted'));
    tx.publish();
    for (const event of deleted.values()) notifyCommit(event);
    for (const next of plan.changed) notifyCommit({ ...receipt(next.id, versionOf(next)), library: tx.version });
    return targets.map((b) => ({
      ...result(b.id, hit.has(b.id) ? 'committed' : 'deleted'),
      commit: deleted.get(b.id),
    }));
  });
}
export function install(c: BooksCtx) {
  ctx = c;
  lastWarning = 0;
  bind((id) => books.get(id));
  registerDrainer(async (submit) => {
    const pending = await drainQueue(books, flushLate, submit);
    if (pending.length) throw pending[0].error ?? new LibraryError('busy');
  });
  ctx.on('remoteBooks', ctx.safe(pull));
}
