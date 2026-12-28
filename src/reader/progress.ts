import type { Book } from '../types/model.ts';
import type { Action, Movement } from '../core/progress.ts';
import { record, same, settle, validAction } from '../core/progress.ts';
import { commitProgress, member, observed } from '../core/progressCommit.ts';
import { books, onBookFlush } from '../core/books.ts';
import { state } from '../core/bookstate.ts';
import { result, schedule, track } from '../core/bookqueue.ts';
import { isFrozen, registerDrainer, storage } from '../core/store.ts';

const PREFIX = 'mv-progress:',
  quiet = { reader: 400, doc: 500, media: 1000 },
  max = { reader: 5000, doc: 5000, media: 10000 };
interface Entry {
  book: Book;
  instance?: string;
  action: Action;
  sent?: Action;
  since: number;
  timer?: number;
  task?: Promise<void>;
  again?: boolean;
  journal?: string;
}
const pending = new Map<string, Entry>(),
  samplers = new Set<() => void>();
let seq = 0,
  owner: string,
  stamp: string,
  warn: () => void;
const target = (book: Book, kind: Movement['kind'], page: string) => JSON.stringify([book.id, kind, page]);
export function pendingMove(book: Book, kind: Movement['kind'], page = '') {
  const entry = pending.get(target(book, kind, page));
  return entry?.book === book ? entry.action : undefined;
}
export const pendingPosition = (book: Book, kind: Movement['kind'], page?: string) =>
  pendingMove(book, kind, page)?.value;
export function onSample(sample: () => void) {
  samplers.add(sample);
  return () => samplers.delete(sample);
}
export function moved(book: Book, move: Movement): void {
  if (isFrozen() || books.get(book.id) !== book) return;
  const key = target(book, move.kind, move.page),
    base = observed(book, move.kind, move.page);
  let entry = pending.get(key);
  if (entry && entry.book !== book) {
    clearTimeout(entry.timer);
    pending.delete(key);
    entry = undefined;
  }
  if (!entry && same(base, move.value) && (move.kind !== 'doc' || book.docPos?.at(-1)?.page === move.page)) return;
  const action = record(move, ++seq, base, entry?.sent),
    now = performance.now();
  if (!entry) {
    entry = { book, instance: state(book).base?.instance, action, since: now };
    pending.set(key, entry);
  }
  entry.action = action;
  clearTimeout(entry.timer);
  const delay = Math.min(quiet[move.kind], max[move.kind] - (now - entry.since));
  entry.timer = setTimeout(() => flush(key, entry), Math.max(0, delay));
}
function flush(key: string, entry: Entry) {
  if (pending.get(key) !== entry) return;
  clearTimeout(entry.timer);
  if (entry.task) {
    entry.again = true;
    return;
  }
  if (isFrozen()) return;
  const { book } = entry;
  const fields = ['progress:' + key];
  entry.task = schedule([book.id], async (submit) => {
    do {
      entry.again = false;
      if (pending.get(key) !== entry) return;
      const sent = (entry.sent = entry.action);
      entry.since = performance.now();
      entry.instance ??= state(book).base?.instance;
      if (!entry.instance && books.get(book.id) === book) throw new Error('unconfirmed book');
      const ok = !!entry.instance && (await commitProgress(book, entry.instance, sent, submit));
      entry.sent = undefined;
      track(book, result(book.id, ok ? 'committed' : 'unchanged'), fields);
      if (pending.get(key) !== entry) return;
      const next = settle(entry.action, sent, ok);
      if (!next) {
        clearTimeout(entry.timer);
        pending.delete(key);
        const journal = entry.journal;
        if (journal) submit(() => remove(journal));
        return;
      }
      entry.action = next;
    } while (entry.again);
  })
    .catch((error: unknown) => {
      track(book, result(book.id, 'failed', 0, error), fields);
      if (entry.sent) entry.action = settle(entry.action, entry.sent, false) ?? entry.action;
      entry.sent = undefined;
      if (!isFrozen()) warn();
    })
    .finally(() => {
      entry.task = undefined;
    });
}
export function flushProgress(): void {
  if (isFrozen()) return;
  for (const sample of samplers) sample();
  for (const [key, entry] of pending) flush(key, entry);
}
function remove(key: string, expected?: string) {
  try {
    const { kv } = storage();
    if (expected === undefined || kv.get(key) === expected) kv.remove(key);
  } catch {
    if (!isFrozen()) warn();
  }
}
function exit() {
  if (isFrozen()) return;
  flushProgress();
  if (!stamp) return;
  for (const [key, entry] of pending) {
    const { book, instance, action } = entry;
    if (!instance || books.get(book.id) !== book || !member(book, action)) continue;
    try {
      const journal = (entry.journal = PREFIX + owner + key);
      storage().kv.set(journal, JSON.stringify({ stamp, id: book.id, instance, action }));
    } catch {
      warn();
    }
  }
}
const replaying = new Map<string, Promise<void>>();
let retry = false,
  requested = false;
export function restoreProgress(): void {
  requested = true;
  if (isFrozen() || !stamp) return;
  retry = false;
  const { kv } = storage();
  try {
    for (const key of kv.keys()) {
      if (!key.startsWith(PREFIX) || key.startsWith(PREFIX + owner) || replaying.has(key)) continue;
      const raw = kv.get(key);
      if (!raw) continue;
      let saved: { id?: unknown; instance?: unknown; action?: unknown; stamp?: unknown } | null;
      try {
        saved = JSON.parse(raw);
      } catch {
        remove(key, raw);
        continue;
      }
      const { id, instance, action } = saved ?? {};
      const book = typeof id === 'string' ? books.get(id) : undefined;
      if (
        saved?.stamp !== stamp ||
        typeof id !== 'string' ||
        !book ||
        typeof instance !== 'string' ||
        instance !== state(book).base?.instance ||
        !validAction(action)
      ) {
        remove(key, raw);
        continue;
      }
      const task = schedule([id], async (submit) => {
        if (kv.get(key) !== raw) return;
        await commitProgress(book, instance, action, submit, true);
        submit(() => remove(key, raw));
      });
      replaying.set(key, task);
      void task.then(
        () => replaying.delete(key),
        () => {
          replaying.delete(key);
          retry = true;
          warn();
        },
      );
    }
  } catch {
    warn();
  }
}
let stamped: Promise<void> | undefined;
export async function progressRestored(): Promise<void> {
  await stamped;
  await Promise.allSettled(replaying.values());
}
export function installProgress(failure: () => void) {
  owner = crypto.randomUUID();
  warn = failure;
  stamped = storage()
    .library.readVersion()
    .then((v) => {
      stamp = JSON.stringify([v.instanceId, v.epoch]);
      if (requested) restoreProgress();
    }, failure);
  onBookFlush(() => {
    if (retry) restoreProgress();
    flushProgress();
  });
  registerDrainer(async () => {
    await Promise.all([...replaying.values(), ...Array.from(pending.values(), (e) => e.task)]);
    if (retry || pending.size) throw new Error('unconfirmed progress');
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushProgress();
  });
  window.addEventListener('pagehide', exit);
}
