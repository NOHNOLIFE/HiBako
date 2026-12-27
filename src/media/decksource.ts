import type { Ctx } from '../types/ctx.ts';
import type { ListSource } from '../types/panes.ts';
import type { FileRun } from '../reader/filequeue.ts';
import type { QueueItemView } from './types.ts';
import { clock } from '../core/model.ts';
import { rangeText, toggleType } from '../core/playlist.ts';
import { t } from '../core/locale.ts';
import { iconButton, main, make, pickCheck, setLabel } from '../ui/dom.ts';
import { listTools } from '../ui/listtools.ts';
import { fileQueue, queueInfo } from '../reader/filequeue.ts';
import { favorites } from './deckfav.ts';

type Source = ListSource<QueueItemView, FileRun<QueueItemView>>;

export function install(ctx: Ctx): void {
  const Q = () => ctx.media.queue;
  function filterPanel() {
    const el = make('div', 'deck-pop'),
      key = (id: string, name: string, label: string, on: () => boolean, run: () => void) => {
        const b = pickCheck(iconButton(name, '', run, 'keep-pop'));
        b.dataset.id = id;
        el.append(b);
        return () => {
          setLabel(b, t(label));
          b.setAttribute('aria-pressed', String(on()));
        };
      },
      type = (id: 'audio' | 'video', name: string, label: string) =>
        key(
          id,
          name,
          label,
          () => Q().types.includes(id),
          () => Q().setTypes(toggleType(Q().types, id)),
        ),
      keys = [
        type('audio', 'music', 'deckAudio'),
        type('video', 'film', 'deckVideo'),
        key(
          'marked',
          'bookmark',
          'deckMarked',
          () => Q().marked,
          () => Q().setMarked(!Q().marked),
        ),
      ];
    return { label: 'deckFilter', el, on: () => Q().filtering(), sync: () => keys.forEach((fn) => fn()) };
  }
  const list: Source = {
    ...fileQueue<QueueItemView>(ctx, {
      items: () => Q().items(),
      grouped: () => Q().grouped,
      scope: () => Q().favorites.source(),
      passes: (it) => !it.filtered,
      current: (it) => it.current,
      tag: ({ page }) => rangeText(page) || (page.d ? clock(page.d) : ''),
      mark(el, { join }) {
        el.classList.toggle('join-up', join === 'up' || join === 'both');
        el.classList.toggle('join-down', join === 'down' || join === 'both');
      },
      actions: [
        { id: 'locate', icon: 'locate', label: 'locateFile', run: (it) => ctx.media.follow.locate(it) },
        { id: 'remove', icon: 'close', label: 'deckRemove', run: (it) => Q().remove(it) },
      ],
      move: (chosen, to) => Q().move(chosen, to),
      remove: (chosen) => Q().removeAll(chosen),
      lists: () => Q().favorites,
      icon: 'playlist',
    }),
    id: 'all',
    icon: 'playlist',
    label: () => t('deckList'),
    short: () => t('smList'),
    look: 'lookPlayerR',
    open: (it) => Q().play(it),
    openNew({ book, page, kind }, _g, target) {
      const act = target.closest<HTMLElement>('.t-btn');
      if (!act) return { kind: 'deck', run: () => ctx.deck.open({ book, page, kind }) };
      return act.dataset.id === 'locate'
        ? { kind: 'window', run: () => ctx.openWindow({ book: book.id, page: { name: page.name, f: 0.5 } }) }
        : null;
    },
    empty: () => ({ text: t('deckEmpty') }),
    title: () => t('deckList'),
    tools: (picked, split) =>
      listTools<QueueItemView>(
        ctx,
        {
          icon: 'playlist',
          picked: picked as () => QueueItemView[],
          filter: filterPanel(),
          arrange: {
            info: () => queueInfo(Q().items()),
            grouped: () => Q().grouped,
            setGrouped: (v) => Q().setGrouped(v),
            files: (kind, chosen) => Q().arrangeFiles(kind, chosen),
            books: (kind, chosen) => Q().arrangeBooks(kind, chosen),
          },
          switcher: (at) => favorites(ctx, at),
        },
        split,
      ),
  };
  ctx.lists.add('player', 'right', {
    look: 'lookPlayerR',
    sources: () => [list] as ListSource[],
    label: () => t('deckList'),
    home: () => document.querySelector<HTMLElement>('.deck') ?? main,
  });
  const redraw = (): void => ctx.lists.changed('right');
  ctx.on('queue', redraw);
  ctx.on('media', (key) => {
    if (key !== 'track' && key !== 'merge') return;
    redraw();
    if (key === 'track') ctx.lists.changed('right', 'show');
  });
}
