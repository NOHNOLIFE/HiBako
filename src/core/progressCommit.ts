import type { Book } from '../types/model.ts';
import type { DrainChannel } from '../types/storage.ts';
import type { Action, Position } from './progress.ts';
import type { Plan } from './bookplan.ts';
import { decide } from './progress.ts';
import { readingAnchor, readingPositions, storedReadingPosKey } from './readingPositions.ts';
import { books } from './books.ts';
import { capture, planCommit, receipt, versionOf } from './bookplan.ts';
import { epoch, notifyCommit } from './bookqueue.ts';
import { publish, state } from './bookstate.ts';
import { snap } from './merge.ts';
import { isNewerSchema, normalize } from './normalize.ts';
import { allPages } from './sources.ts';
import { posOf, withPos } from './docreader.ts';
import { storage } from './store.ts';
import { LibraryError, RevisionConflict } from './library.ts';
import { emit } from './events.ts';

export function observed(book: Book, kind: Action['kind'], page: string): Position {
  if (kind === 'reader') return readingPositions.get(book.id);
  if (kind === 'doc') return posOf(book, page) ?? null;
  const t = book.mediaPos?.find((e) => e?.page === page)?.t;
  return t && Number.isFinite(t) && t > 0 ? t : null;
}
export function member(book: Book, action: Action): boolean {
  const name = action.kind === 'reader' ? action.value?.name : action.page;
  return !name || allPages(book).some((p) => p.name === name);
}

export async function commitProgress(
  book: Book,
  instance: string,
  action: Action,
  submit: DrainChannel,
  replay = false,
): Promise<boolean> {
  const { id } = book,
    token = epoch(),
    store = storage();
  const live = () => books.get(id) === book && state(book).base?.instance === instance && member(book, action);
  const valid = (raw?: Book): raw is Book => {
    if (token !== epoch()) throw new LibraryError('stale');
    return (
      !!raw &&
      raw.id === id &&
      live() &&
      !isNewerSchema(raw) &&
      versionOf(raw).instance === instance &&
      member(raw, action)
    );
  };
  if (!live()) return false;
  if (action.kind === 'reader') {
    const key = storedReadingPosKey(id),
      { library } = store;
    for (let attempt = 0; ; attempt++) {
      const probe = await submit(() => library.mutateUserData([key], (values) => values.get(key)));
      let stored: unknown;
      try {
        stored = JSON.parse(probe.result ?? 'null');
      } catch {}
      const decision = decide(action, readingAnchor(stored));
      if (decision === 'discard') return false;
      if (decision === 'unchanged' && probe.result !== undefined) return true;
      if (!valid(await store.books.get(id))) return false;
      if (await submit(() => library.tryCommit({ userData: new Map([[key, JSON.stringify(action.value)]]) }, probe)))
        return true;
      if (attempt >= 2) throw new RevisionConflict();
    }
  }
  const key = action.kind === 'doc' ? 'docPos' : 'mediaPos',
    keys = [key],
    before = { mine: capture(book, keys), keys, edits: [], instance };
  let plan: Plan | undefined,
    accepted = false,
    planned = false;
  await submit(() =>
    store.books.update(
      [id],
      (_, raw) => {
        planned = true;
        if (!valid(raw)) return;
        const version = versionOf(raw),
          latest = normalize(capture(raw, keys)),
          decision = decide(action, observed(latest, action.kind, action.page));
        accepted = decision !== 'discard';
        const recent = action.kind === 'doc' && !replay && latest.docPos?.at(-1)?.page !== action.page;
        if (decision !== 'write' && !(accepted && recent)) {
          plan = { status: 'unchanged', version, value: latest, keys };
          return;
        }
        const fields = snap(capture(latest, keys));
        if (action.kind === 'doc')
          latest.docPos = withPos(latest.docPos, action.page, action.value, action.text, action.r);
        else {
          latest.mediaPos = latest.mediaPos.filter((e) => e?.page !== action.page);
          if (action.value !== null) latest.mediaPos.push({ page: action.page, t: action.value });
        }
        plan = planCommit({ ...version, fields }, { ...before, mine: capture(latest, keys) }, raw, Date.now());
        if (plan.status === 'committed') return plan.value;
      },
      'progress',
    ),
  );
  if (!planned) throw new LibraryError('unavailable');
  if (!plan?.value || !live() || epoch() !== token) return false;
  const changed = publish(book, before, plan, false);
  if (plan.status === 'committed') notifyCommit(receipt(id, plan.version!));
  if (changed.length) emit('synced', book, changed);
  return accepted;
}
