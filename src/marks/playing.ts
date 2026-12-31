import type { Ctx } from '../types/ctx.ts';
import type { Book, Page } from '../types/model.ts';
import type { FileRef, ListSource } from '../types/panes.ts';
import type { MarkItem } from './types.ts';
import type { MarksShared } from './bookmarks.ts';
import type { MarkGroup } from './source.ts';
import type { QueueItemView } from '../media/types.ts';
import { rawMarks } from '../core/markindex.ts';
import { pageNumber } from '../core/pageindex.ts';
import { refKey } from '../core/playlist.ts';
import { EPS, clipOf } from '../core/timeline.ts';
import { fileLead } from '../reader/filequeue.ts';
import { isMedia } from './list.ts';

interface FileGroup extends MarkGroup {
  page: Page;
}
type Base = Omit<
  ListSource<MarkItem, MarkGroup>,
  'id' | 'icon' | 'label' | 'count' | 'groups' | 'here' | 'start' | 'empty' | 'title'
>;

export function playing(ctx: Ctx, S: MarksShared, shared: Base): void {
  const { t } = ctx,
    Q = () => ctx.media.queue;
  function groupOf({ book, page }: { book: Book; page: Page }, named: boolean): FileGroup {
    const clip = clipOf(page),
      all = rawMarks(book).mediaMarks(page.name),
      marks = clip ? all.filter((b) => b.t >= clip.a && b.t <= clip.b) : all;
    let items: MarkItem[] | undefined;
    return {
      key: refKey({ book: book.id, page: page.name }),
      book,
      page,
      n: marks.length,
      inFile: true,
      items: () => (items ??= marks.map((bm) => ({ bm, i: pageNumber(book, page.name) }))),
      now: Q().track()?.page === page,
      ...(named && { name: () => page }),
    };
  }
  const list = (): FileGroup[] =>
    Q()
      .items()
      .filter((it) => !it.filtered || it.current)
      .map((it) => groupOf(it, true))
      .filter((g) => g.n);
  const tally = (groups: readonly FileGroup[]): number => groups.reduce((n, g) => n + g.n, 0);
  function here(track: FileRef | null = Q().track()) {
    if (!track) return null;
    const now = ctx.media.track(),
      p = now?.page === track.page ? now : null,
      at = (p ? ctx.player.api.time(p) : (ctx.player.position(track.book, track.page)?.t ?? 0)) + EPS,
      g = groupOf(track, false),
      x = g.items().findLast((x) => (x.bm.t ?? 0) <= at);
    return x ? { group: g.key, key: x.bm.id } : null;
  }
  const base = {
    ...shared,
    look: 'lookPlayerL',
    open({ bm }, { book, page }) {
      if (!isMedia(bm)) return;
      const p = ctx.media.track();
      if (p?.book === book && p.page === page) ctx.player.api.seek(p, bm.t);
      else if (Q().playing()) Q().play({ book, page }, { time: bm.t });
      else Q().resume({ book, page }, bm.t);
      ctx.lists.changed('left', 'jump');
    },
    openNew: ({ bm }, { book, page }, target) =>
      target.closest('.t-tr')
        ? null
        : { kind: 'deck', run: () => ctx.openWindow({ deck: { book: book.id, page: page.name, t: bm.t } }) },
    here: () => here(),
  } satisfies Partial<ListSource<MarkItem, FileGroup>>;
  const fileSource = (file: () => FileRef | null): ListSource<MarkItem, FileGroup> => {
    const own = (): FileGroup[] => {
      const f = file();
      return f ? [groupOf(f, false)].filter((g) => g.n) : [];
    };
    return {
      ...base,
      id: 'one',
      icon: 'music',
      label: () => t('smFile'),
      short: () => t('smNow'),
      count: () => tally(own()),
      groups: own,
      here: () => here(file()),
      empty: () => ({ text: t('bmNone') }),
      title: () => file()?.page ?? t('bookmarks'),
    };
  };
  S.playing = (file) => fileSource(file) as ListSource;
  const one = fileSource(() => Q().track() ?? null),
    all: ListSource<MarkItem, FileGroup> = {
      ...base,
      id: 'all',
      icon: 'playlist',
      label: () => t('deckList'),
      short: () => t('smList'),
      count: () => tally(list()),
      groups: list,
      empty: () => ({ text: t('smListEmpty') }),
      title: () => t('bookmarks'),
      lead: fileLead<QueueItemView, FileGroup>(ctx, {
        icon: 'play',
        open: (g) => (Q().playing() ? Q().play(g) : Q().resume(g)),
        items: () => Q().items(),
        grouped: () => Q().grouped,
        move: (list, to) => Q().move(list, to),
      }),
    };
  ctx.lists.add('player', 'left', {
    look: 'lookPlayerL',
    sources: () => [one, all] as ListSource[],
    label: () => t('bookmarks'),
    home: () => document.querySelector<HTMLElement>('.deck') ?? ctx.main,
  });
  ctx.on('queue', (key) => key === 'list' && ctx.lists.changed('left'));
  ctx.on('media', (key) => {
    if (key !== 'track') return;
    ctx.lists.changed('left');
    ctx.lists.changed('left', 'show');
  });
}
