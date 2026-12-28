import type { Book, Page, PageName, Seconds } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { MediaPlayer, MediaState } from './types.ts';
import { mediaPosition } from '../core/progress.ts';
import { moved, onSample, pendingPosition } from '../reader/progress.ts';
import { allPages } from '../core/sources.ts';
import { clipOf, startIn } from '../core/timeline.ts';
import { mediaDone, mediaEntry } from '../core/readstate.ts';
import { avOf } from '../core/model.ts';
import { finishFile, touch } from '../reader/seen.ts';

export function upsertByPage<T extends { page: PageName }>(
  list: readonly T[],
  names: ReadonlySet<PageName>,
  page: PageName,
  patch: Omit<T, 'page'> | null,
): T[] | null {
  if (!names.has(page)) return null;
  const old = list.find((x) => x?.page === page),
    same = patch ? !!old && Object.keys(patch).every((k) => Reflect.get(old, k) === Reflect.get(patch, k)) : !old;
  if (same) return null;
  const next = list.filter((x) => x?.page !== page);
  if (patch) next.push({ page, ...patch } as T);
  return next;
}

const indexes = new WeakMap<
  Book,
  { pages: Book['pages']; parked: Book['parked']; size: number; names: Set<PageName> }
>();
export function positionNames(book: Book): ReadonlySet<PageName> {
  const old = indexes.get(book),
    size = book.pages.length + (book.parked?.length ?? 0);
  if (old && old.pages === book.pages && old.parked === book.parked && old.size === size) return old.names;
  const names = new Set(allPages(book).map((p) => p.name));
  indexes.set(book, { pages: book.pages, parked: book.parked, size, names });
  return names;
}

export type MediaPositionSource = 'play' | 'seek' | 'ended';
export function mediaAction(
  book: Book,
  page: Page,
  t: Seconds,
  source: MediaPositionSource,
  duration = page.d ?? null,
): void {
  const value = source === 'ended' ? null : mediaPosition(page, duration, t);
  if (value === undefined) return;
  touch(book);
  if (source === 'ended' || (source === 'play' && mediaDone(page, duration, t))) finishFile(book, page);
  moved(book, { kind: 'media', page: page.name, value, source });
}

export function install(_ctx: Ctx, S: MediaState): void {
  const { api, times } = S;
  const savedPos = (book: Book | null | undefined, page: Page): Seconds => {
    const pending = book && pendingPosition(book, 'media', page.name);
    if (typeof pending === 'number' || pending === null) return pending ?? 0;
    const e = book?.mediaPos.find((x) => x?.page === page.name);
    return e && Number.isFinite(e.t) && e.t > 0 ? e.t : 0;
  };
  const resume = (book: Book | null | undefined, page: Page): Seconds =>
    startIn(clipOf(page), times.get(page) ?? mediaEntry(page, page.d ?? null, savedPos(book, page)));
  const entry = (book: Book, page: Page): Seconds => {
    const p = S.find(book, page),
      ready = p?.state === 'ready',
      t = ready ? p.el.currentTime : (times.get(page) ?? savedPos(book, page));
    return startIn(clipOf(page), mediaEntry(page, ready ? api.duration(p) : (page.d ?? null), t));
  };
  const reopen = (book: Book, fresh: boolean): void => {
    for (const i of avOf(book)) {
      const page = book.pages[i],
        t = times.get(page);
      if (fresh) {
        if (t !== undefined && page !== S.track?.page) times.set(page, entry(book, page));
      } else if (t === undefined) {
        const saved = savedPos(book, page);
        if (saved) times.set(page, saved);
      }
    }
  };
  const rest = (page: Page, t: Seconds): void => void times.set(page, t);
  const forget = (page: Page): void => void times.delete(page);
  const playing = new WeakMap<MediaPlayer, { book: Book; page: Page; mount: number; time: Seconds }>();
  const remember: MediaState['remember'] = (p, phase) => {
    if (phase === 'ended') {
      playing.delete(p);
      mediaAction(p.book, p.page, 0, 'ended');
      return;
    }
    const { book, page, el, mountId: mount } = p,
      time = el.currentTime;
    if (phase === 'begin') {
      playing.set(p, { book, page, mount, time });
      return;
    }
    const last = playing.get(p);
    if (phase === 'pause') playing.delete(p);
    if (
      !last ||
      last.page !== page ||
      last.book !== book ||
      last.mount !== mount ||
      p.state !== 'ready' ||
      p.done ||
      el.ended ||
      el.error ||
      !Number.isFinite(time)
    )
      return;
    const previous = last.time;
    last.time = time;
    if (phase !== 'position' && !el.seeking && time > previous) mediaAction(book, page, time, 'play', api.duration(p));
  };
  onSample(() => {
    const p = S.track;
    if (p && !p.el.paused) remember(p, 'play');
  });
  Object.assign(S, { savedPos, resume, entry, reopen, rest, forget, remember });
}
