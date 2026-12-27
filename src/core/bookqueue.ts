import type { DrainChannel } from '../types/storage.ts';
import type { Book } from '../types/model.ts';
import type { BookCommit, SaveResult, SaveStatus } from './types.ts';

interface Ticket {
  channel?: DrainChannel;
}
const tickets = new Set<Ticket>();
const tails = new Map<string, Promise<void>>(),
  flushing = new Set<() => void>();
let exclusive: Promise<void> | undefined,
  generation = 0;
export const epoch = () => generation;
export function invalidateBookWrites(): void {
  generation++;
}
export function schedule<T>(ids: readonly string[] | null, run: (submit: DrainChannel) => Promise<T>): Promise<T> {
  const waits = new Set(ids ? ids.map((id) => tails.get(id)) : tails.values());
  if (exclusive) waits.add(exclusive);
  const ticket: Ticket = {};
  tickets.add(ticket);
  const submit: DrainChannel = (fn) => (ticket.channel ? ticket.channel(fn) : fn());
  const task = Promise.all(waits).then(() => run(submit));
  const tail = task.then(done, done);
  if (ids) for (const id of ids) tails.set(id, tail);
  else exclusive = tail;
  function done() {
    tickets.delete(ticket);
    if (ids) {
      for (const id of ids) if (tails.get(id) === tail) tails.delete(id);
    } else if (exclusive === tail) exclusive = undefined;
  }
  return task;
}
export const result = (id: string, status: SaveStatus, batch = 0, error?: unknown): SaveResult => ({
  id,
  status,
  batch,
  ok: status === 'committed' || status === 'unchanged',
  ...(error !== undefined && { error }),
});
const dirty = new Map<Book, Map<string | undefined, SaveResult>>();
export function track(book: Book, r: SaveResult, keys?: string[]) {
  const pending = dirty.get(book) ?? new Map<string | undefined, SaveResult>();
  if (r.status === 'deleted' || (r.ok && !keys)) dirty.delete(book);
  else if (!r.ok) {
    for (const key of keys ?? [undefined]) pending.set(key, r);
    dirty.set(book, pending);
  } else {
    for (const key of keys ?? []) pending.delete(key);
    if (!pending.size) dirty.delete(book);
  }
}
export function forgetFailure(book: Book, key: string, r: SaveResult) {
  const pending = dirty.get(book);
  if (pending?.get(key) !== r) return;
  pending.delete(key);
  if (!pending.size) dirty.delete(book);
}
export function onBookFlush(fn: () => void): () => void {
  flushing.add(fn);
  return () => flushing.delete(fn);
}
export async function drainQueue(
  books: Map<string, Book>,
  flushLate: (book: Book) => void,
  submit?: DrainChannel,
): Promise<SaveResult[]> {
  for (const flush of flushing) flush();
  for (const id of [...tails.keys()]) {
    const book = books.get(id);
    if (book) flushLate(book);
  }
  if (submit) for (const ticket of tickets) ticket.channel = submit;
  await Promise.all([...tails.values(), exclusive]);
  for (const b of dirty.keys()) if (books.get(b.id) !== b) dirty.delete(b);
  return [...dirty.values()].map((x) => x.values().next().value!);
}
const commits = new Set<(event: BookCommit) => void>();
export function onBookCommit(fn: (event: BookCommit) => void): () => void {
  commits.add(fn);
  return () => commits.delete(fn);
}
export function notifyCommit(event: BookCommit) {
  for (const fn of commits)
    try {
      fn(event);
    } catch (e) {
      console.warn(e);
    }
}
