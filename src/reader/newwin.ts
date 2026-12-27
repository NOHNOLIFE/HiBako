import type { Ctx } from '../types/ctx.ts';
import type { PageId } from '../types/route.ts';
import type { Stage } from '../types/prefs.ts';
import type { WindowIntent } from './types.ts';
import { readingId } from './resume.ts';
import { handOff } from '../core/handoff.ts';
import type { Handoff } from '../core/handoff.ts';
import { pageList } from '../core/model.ts';
import { smallStage, STAGES } from '../core/deck.ts';
import { frameFor } from '../ui/winsize.ts';

export function openWindow(ctx: Ctx, intent?: WindowIntent): void {
  ctx.flush();
  ctx.prefs.save();
  const data: Handoff = {
    ids: [...(intent?.ids ?? ctx.shelves.temp())],
    book: intent?.book !== undefined ? intent.book : readingId(ctx),
    search: ctx.searchHandoff(),
  };
  if (intent?.tempId) {
    data.tempId = intent.tempId;
    data.shelf = null;
  } else if (intent?.shelf !== undefined) data.shelf = intent.shelf;
  else data.shelf = ctx.shelves.current();
  if (intent?.tempListId) {
    data.tempListId = intent.tempListId;
    data.playlist = null;
  } else if (intent?.playlist !== undefined) data.playlist = intent.playlist;
  else if (intent?.deck?.book) data.playlist = null;
  else if (ctx.media?.queue?.favorites) data.playlist = ctx.media.queue.favorites.current()?.id ?? null;
  if (intent?.listRuns) data.listRuns = intent.listRuns.map((r) => ({ book: r.book, pages: [...r.pages] }));
  else if (ctx.media?.queue?.favorites)
    data.listRuns = ctx.media.queue.favorites.temp().map((r) => ({ book: r.book, pages: [...r.pages] }));
  if (intent?.page) data.page = intent.page;
  if (intent?.shelve) data.shelve = true;
  if (intent?.clone) data.clone = true;
  let page: PageId = intent?.openOverview ?? 'reader',
    stage: Stage = STAGES.view;
  if (intent?.deck) {
    data.deck = { ...intent.deck };
    const { book: id, page: name } = intent.deck,
      book = id ? ctx.books.get(id) : undefined,
      file = book && name ? pageList(book).find((x) => x.name === name) : undefined;
    page = 'player';
    stage = ctx.deck.stage(book && file ? { book, page: file } : undefined);
  }
  if (intent?.openShelf) {
    page = 'library';
    data.openShelf = { ...intent.openShelf };
    if (data.openShelf.view === 'expired') data.openShelf.reveal = ctx.shelfAnchor() ?? undefined;
  }
  if (intent?.openOverview) data.openOverview = intent.openOverview;
  if (intent?.doc) {
    page = 'text';
    data.doc = { ...intent.doc };
  }
  const copy = handOff(data);
  if (!copy) ctx.sayKey('storage');
  const size = intent?.clone ? undefined : frameFor(ctx, page, smallStage(stage), ctx.deck.frame.rect());
  ctx.host.windows.openCopy({ query: { copy }, size });
}
