import type { Ctx } from '../types/ctx.ts';
import type { Book, BookId, Page } from '../types/model.ts';
import type { Heard, Seen } from '../core/stats.ts';
import type { ReadFocus } from '../media/types.ts';
import {
  FLUSH,
  createRecorder,
  dayOf,
  forget,
  forgetIn,
  hasExpired,
  logKey,
  rename,
  renameIn,
  rollup,
  weekHours,
} from '../core/stats.ts';
import { onBookCommit } from '../core/books.ts';
import { isLong } from '../core/imagecrop.ts';
import { pageKind } from '../core/model.ts';
import { isFrozen, storage } from '../core/store.ts';
import { origin } from '../core/virtual.ts';

const quiet =
  <A extends unknown[]>(fn: (...args: A) => void) =>
  (...args: A): void => {
    try {
      fn(...args);
    } catch {}
  };
export const usage = {
  flush: async (): Promise<void> => {},
  clear: async (): Promise<void> => {},
  hours: async (_week: string): Promise<number | null> => null,
};
export function install(ctx: Ctx): void {
  const { windows } = ctx.host,
    { stats, library } = storage(),
    source = library.loadedVersion?.instanceId,
    win = crypto.randomUUID().slice(0, 8);
  if (!source) return;
  const rec = createRecorder(Date.now());
  let day = dayOf(Date.now()),
    written = '',
    opened: BookId | null = null,
    doc = '';

  async function flush(): Promise<void> {
    if (isFrozen()) return;
    const now = Date.now(),
      list = rec.entries(now),
      text = JSON.stringify(list);
    let saved: Promise<void> | undefined;
    if (list.length && text !== written) {
      written = text;
      saved = stats.put(logKey(source!, day, win), list).catch(() => {});
    }
    if (dayOf(now) !== day) {
      day = dayOf(now);
      rec.turn(now);
    }
    await saved;
  }
  const channel = windows.channel('hibako-stats');
  channel?.onMessage(quiet(() => rec.turn(Date.now())));
  usage.flush = flush;
  usage.hours = async (week) => weekHours(await stats.all(), source, week);
  usage.clear = async () => {
    rec.turn(Date.now());
    channel?.post('clear');
    await stats.edit((all) => all.clear());
  };
  const edit = (fn: Parameters<typeof stats.edit>[0]): void => void stats.edit(fn).catch(() => {});

  function where(): Seen | null {
    if (windows.isHidden()) return null;
    const p = ctx.route.current(),
      base = ctx.route.base();
    if (base === 'text') {
      const now = ctx.doc.current;
      return { p, ...(now && { b: now.book, f: now.page }) };
    }
    if (p === 'library' || base !== 'reader' || !ctx.current) return { p };
    return { p, b: ctx.current.id, ...(p === 'reader' && { m: ctx.view.single ? 'single' : 'strip' }) };
  }
  function see(): void {
    const s = where(),
      open = !!s?.b && s.b === opened;
    if (open) opened = null;
    if (rec.see(Date.now(), s, open)) page();
  }
  let focused: ReadFocus | null = null;
  function page(): void {
    const on = !windows.isHidden() && ctx.route.current() === 'reader' && focused?.book === ctx.current,
      file = on ? focused!.page : null;
    rec.page(
      Date.now(),
      file && (() => (pageKind(file) === 'image' && isLong(file.w ?? 1, file.h ?? 1) ? 'long' : pageKind(file))),
    );
  }
  let heard: { book: Book; page: Page; as: Heard } | null = null;
  function hear(): void {
    const p = ctx.media.track();
    if (!p) return rec.hear(Date.now(), null, false);
    if (heard?.page !== p.page || heard.book !== p.book) {
      const o = origin(p.page);
      heard = {
        book: p.book,
        page: p.page,
        as: {
          b: o ? o.book.id : p.book.id,
          f: o ? o.page.name : p.page.name,
          ...(p.book.virtual && { v: p.book.id }),
          a: p.kind,
        },
      };
    }
    const { as } = heard;
    as.by = p.by ?? 'user';
    if (p.page.d) as.len = Math.round(p.page.d);
    rec.hear(Date.now(), as, p.state === 'ready' && !p.el.paused, p.done);
  }

  ctx.route.on(quiet(see));
  ctx.route.watch(
    quiet((what) => {
      const now = what === 'text' ? ctx.doc.current : null,
        key = now ? now.book + '\n' + now.page : '';
      if (!key || key === doc) return;
      doc = key;
      if (ctx.started) opened = now!.book;
      see();
    }),
  );
  ctx.on('select', (book, auto) => {
    if (book && !auto && ctx.started) opened = book.id;
    see();
  });
  ctx.on('transport', (field) => {
    if (field === 'running') rec.run(Date.now(), ctx.transport.running);
    if (field === 'single') see();
  });
  ctx.on('media', (key) => {
    if (key === 'focus') {
      focused = ctx.media.focus();
      page();
    } else if (key === 'state' || key === 'track' || key === 'time') hear();
  });
  ctx.on('tally', (kind, counts) => rec.note(Date.now(), kind, counts));
  const gone = new Set<BookId>();
  onBookCommit(({ id, deleted }) => {
    if (!deleted) return;
    if (!gone.size)
      setTimeout(() => {
        const ids = new Set(gone);
        gone.clear();
        rec.edit(forgetIn(ids));
        edit((all) => forget(all, ids));
      });
    gone.add(id);
  });
  ctx.on('removed', (book) => rec.edit(forgetIn(new Set([book.id]))));
  ctx.on('renamed', (book, names) => {
    rec.edit(renameIn(book.id, names));
    edit((all) => rename(all, book.id, names));
  });

  const act = (): void => rec.act(Date.now());
  for (const type of ['pointerdown', 'keydown', 'wheel'] as const)
    addEventListener(type, act, { capture: true, passive: true });
  windows.onVisibility(
    quiet((hidden) => {
      see();
      if (hidden) flush();
    }),
  );
  windows.onPageHide(quiet(flush));
  setInterval(quiet(flush), FLUSH);
  see();
  setTimeout(() => {
    const now = Date.now();
    void stats
      .keys()
      .then((keys) => hasExpired(keys, source, now) && !isFrozen() && edit((all) => rollup(all, source, now)))
      .catch(() => {});
  }, 3000);
}
