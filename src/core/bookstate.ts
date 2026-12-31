import type { Book, VirtualBook, VirtualPage } from '../types/model.ts';
import type { Confirmed, Intent, Plan, Version } from './bookplan.ts';
import { at, capture, confirmed, sequenceKeys, PAGE_DATA } from './bookplan.ts';
import type { VirtualEdit } from './sequence.ts';
import { measured, replay, withMeasures } from './sequence.ts';
import { adopt, changes, copyFields, field, merge, mergePages, pageBasis, layout, print, snap } from './merge.ts';
import { fullOf, project, clearPageData } from './virtual.ts';
import { expired } from './status.ts';
import { emit } from './events.ts';

interface Draft {
  base?: Confirmed;
  edits: VirtualEdit[];
  queue: Set<Intent>;
}
const drafts = new WeakMap<Book, Draft>();
export function state(book: Book): Draft {
  let d = drafts.get(book);
  if (!d) drafts.set(book, (d = { edits: [], queue: new Set() }));
  return d;
}
export function snapshot(book: Book, fields?: readonly string[]): Intent {
  const d = state(book);
  const keys =
    d.base && fields && !fields.some((k) => k === 'order' || k === 'parked') ? [...new Set(fields)] : undefined;
  const intent = {
    mine: capture(book, keys),
    keys,
    edits: keys ? [] : [...d.edits],
    instance: d.base?.instance ?? crypto.randomUUID(),
  };
  d.queue.add(intent);
  return intent;
}
export function lateFields(book: Book): string[] {
  const sent = new Map<string, unknown>();
  for (const intent of state(book).queue) {
    const keys = intent.keys ?? new Set([...Object.keys(intent.mine), ...Object.keys(book)]);
    for (const k of keys)
      if (k !== 'id' && k !== 'updatedAt' && k !== 'schemaVersion' && !(book.virtual && sequenceKeys(k)))
        sent.set(k, intent.mine[k]);
  }
  if (!sent.size) return [];
  const live = capture(book, [...sent.keys()]);
  return [...sent.keys()].filter((k) => print(live[k]).s !== print(sent.get(k)).s);
}
export function admit(book: Book, version: Version) {
  state(book).base = confirmed(book, version);
}

let beforePages: (b: VirtualBook) => void = () => {};
let removedPages: (b: VirtualBook, names: string[]) => void = () => {};
export function observePages(before: typeof beforePages, removed: typeof removedPages) {
  beforePages = before;
  removedPages = removed;
}
const usable = (book: Book) => !expired(book);
function showSequence(book: VirtualBook, pages: VirtualPage[]): void {
  beforePages(book);
  project(book, pages, usable);
}
export function rejectOrigins(book: VirtualBook, ids: ReadonlySet<string>): boolean {
  const d = state(book),
    gone = new Set<string>();
  const filter = (edits: VirtualEdit[]) =>
    edits.filter((e) => {
      if (e.kind !== 'insert') return true;
      e.pages = e.pages.filter((p) => {
        if (!ids.has(p.ref.book)) return true;
        gone.add(p.name);
        return false;
      });
      return e.pages.length > 0;
    });
  d.edits = filter(d.edits);
  for (const sent of d.queue) sent.edits = filter(sent.edits);
  if (!gone.size) return false;
  clearPageData(book, gone);
  showSequence(
    book,
    fullOf(book).filter((p) => !gone.has(p.name)),
  );
  return true;
}
export function applyEdit(book: VirtualBook, edit: VirtualEdit): boolean {
  const full = fullOf(book),
    next = replay(full, [edit]);
  if (print(full).l === print(next).l) return false;
  state(book).edits.push(copyFields(edit));
  if (edit.kind === 'remove') clearPageData(book, new Set(edit.names));
  showSequence(book, next);
  emit('synced', book, ['pages', ...(edit.kind === 'remove' ? PAGE_DATA : [])]);
  return true;
}
function publishPages(book: VirtualBook, value: VirtualBook, sent: Intent, ack: boolean, base: Confirmed): boolean {
  const d = state(book),
    old = fullOf(book),
    next = replay(value.pages, d.edits);
  const pages = withMeasures(
    next,
    old,
    ack ? measured(sent.mine.pages as VirtualPage[]) : (base.measures ?? new Map()),
  );
  const changed = print(old).l !== print(pages).l;
  if (changed) {
    const holder = { pages: old };
    adopt(holder, 'pages', pages);
    if (holder.pages !== old) showSequence(book, holder.pages);
  }
  const keep = new Set(pages.map((p) => p.name)),
    gone = new Set(old.filter((p) => !keep.has(p.name)).map((p) => p.name));
  if (ack) for (const edit of sent.edits) if (edit.kind === 'remove') for (const n of edit.names) gone.add(n);
  if (gone.size) {
    clearPageData(book, gone);
    removedPages(book, [...gone]);
  }
  base.measures = measured(value.pages);
  return changed;
}
function sameExceptStamp(a: object, b: object) {
  return print({ ...a, updatedAt: undefined }).l === print({ ...b, updatedAt: undefined }).l;
}
function adoptMarks(book: Book, value: Book['bookmarks']) {
  const old = new Map(book.bookmarks.map((b) => [b.id, b]));
  for (const bm of value) {
    const prev = old.get(bm.id);
    if (prev && sameExceptStamp(prev, bm) && bm.updatedAt !== undefined) prev.updatedAt = bm.updatedAt;
  }
  adopt(book, 'bookmarks', value);
}
export function publish(book: Book, sent: Intent, plan: Plan, ack = true): string[] {
  const d = state(book),
    value = plan.value!,
    version = plan.version!;
  const base: Confirmed = d.base ?? { ...version, fields: new Map() },
    all = plan.keys ?? Object.keys(value).filter((k) => k !== 'id' && k !== '_record');
  const sequence = book.virtual && value.virtual && all.includes('pages');
  const keys = sequence ? all.filter((k) => !sequenceKeys(k)) : all;
  const before = snap(sent.mine),
    live = capture(book, keys),
    rebased = merge(before, live, value, keys).out;
  const ordinary = !value.virtual && !book.virtual && keys.includes('pages');
  const replayPages =
    ordinary && (!ack || d.queue.size > 1 || ['pages', 'sources'].some((k) => print(live[k]).s !== before.get(k)?.s));
  const basis = replayPages
    ? ack
      ? pageBasis(sent.mine as Pick<Book, 'pages' | 'sources'>)
      : base.ordinary
    : undefined;
  const merged = basis && mergePages(basis, live, value, plan.rebound);
  if (merged) rebased.pages = merged;
  if (merged === null) {
    for (const k of ['pages', 'sources', 'folderTime', 'ordered', 'shuffleRevision'])
      if (keys.includes(k)) keys.splice(keys.indexOf(k), 1);
  }
  for (const k of ['updatedAt', 'schemaVersion']) if (keys.includes(k)) rebased[k] = at(value, k);
  const notify: string[] = [];
  if (ack && sent.edits.length) {
    const done = new Set(sent.edits);
    d.edits = d.edits.filter((e) => !done.has(e));
    for (const waiting of d.queue) if (waiting !== sent) waiting.edits = waiting.edits.filter((e) => !done.has(e));
  }
  for (const waiting of d.queue) {
    if (waiting === sent) continue;
    const common = waiting.keys ? keys.filter((k) => waiting.keys!.includes(k)) : keys;
    const after = merge(before, waiting.mine, value, common).out;
    if (basis && common.includes('pages')) {
      after.pages = mergePages(basis, waiting.mine, value, plan.rebound) ?? waiting.mine.pages;
      if (plan.rebound) {
        waiting.mine.sources = copyFields(value.sources);
        waiting.mine.pages = copyFields(after.pages);
      } else if (!common.includes('sources') && print(waiting.mine.sources).l !== print(value.sources).l)
        adopt(waiting.mine, 'sources', copyFields(value.sources));
    }
    for (const k of common) {
      if (k === 'updatedAt' || k === 'schemaVersion') waiting.mine[k] = at(value, k);
      else if (print(waiting.mine[k]).l !== print(after[k]).l) adopt(waiting.mine, k, copyFields(after[k]));
    }
    if (sequence && value.virtual && (!waiting.keys || waiting.keys.includes('pages')))
      waiting.mine.pages = withMeasures(
        replay(value.pages, waiting.edits),
        waiting.mine.pages as VirtualPage[],
        ack ? measured(sent.mine.pages as VirtualPage[]) : (base.measures ?? new Map()),
      );
  }
  for (const k of keys) {
    const actual = at(value, k),
      next = rebased[k];
    if (plan.rebound && (k === 'pages' || k === 'sources')) {
      Reflect.set(book, k, next);
      notify.push(k);
    } else if (print(live[k]).l !== print(next).l) {
      if (k === 'bookmarks') adoptMarks(book, next as Book['bookmarks']);
      else adopt(book, k, next);
      if (k !== 'updatedAt' && k !== 'schemaVersion' && (!ack || plan.follow?.includes(k))) notify.push(k);
    }
    if (actual === undefined) base.fields.delete(k);
    else {
      const fp = field(actual);
      if (!plan.rebound && fp.s !== fp.l) {
        const was = before.get(k),
          held = was?.l === fp.l ? was : print(live[k]).s === was?.s ? print(capture(book, [k])[k]) : null;
        if (held?.l === fp.l) fp.s = held.s;
      }
      base.fields.set(k, fp);
    }
  }
  if (sequence && book.virtual && value.virtual) {
    if (publishPages(book, value, sent, ack, base)) notify.push('pages');
    base.fields.set('pages', field(value.pages));
  }
  if (ordinary && merged !== null) {
    const shape = layout(value);
    if (!plan.rebound) {
      const sentShape = [basis?.layout, plan.localShape].find((x) => x?.l === shape.l);
      if (sentShape) shape.s = sentShape.s;
      else if (!book.parked?.length) shape.s = layout(book).s;
    }
    base.ordinary = pageBasis(value, shape);
  }
  d.base = {
    ...base,
    ...version,
    sequence: sequence || (ordinary && merged !== null) ? version.sequence : base.sequence,
  };
  return notify;
}
export function receive(book: Book, value: Book, version: Version): string[] {
  const base = state(book).base;
  if (!base || base.instance !== version.instance || base.revision > version.revision) return [];
  const mine = capture(book),
    keys = changes(base.fields, mine, value);
  if (book.virtual && value.virtual && !keys.includes('pages')) keys.push('pages');
  const rebound = !!base.ordinary && version.sequence !== base.sequence;
  if (rebound && !keys.includes('sources')) keys.push('sources');
  if (
    base.ordinary &&
    !value.virtual &&
    (keys.includes('sources') || print(value.pages).l !== base.fields.get('pages')?.l)
  ) {
    if (!keys.includes('pages')) keys.push('pages');
  }
  return publish(
    book,
    { mine, edits: [], instance: version.instance },
    { status: 'unchanged', value, version, keys, rebound },
    false,
  );
}
