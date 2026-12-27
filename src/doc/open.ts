import type { Ctx } from '../types/ctx.ts';
import type { DocApi, DocBoot } from './types.ts';
import { books } from '../core/books.ts';
import { pageNumber } from '../core/pageindex.ts';
import { docKind } from '../core/model.ts';
import { t, fmt } from '../core/locale.ts';
import { say } from '../ui/dom.ts';
import { openPopovers } from '../ui/noticelayer.ts';
import { refKey } from '../core/playlist.ts';
import { showExpired } from '../reader/access.ts';
import { createReader } from './reader.ts';
import { docList } from './list.ts';
import { unstashPos } from './load.ts';
import type { Reader, ShowSource } from './reader.ts';
import './strings.ts';

export function install(ctx: Ctx): void {
  const list = docList(ctx);
  let reader: Reader | null = null,
    on = false,
    title = '';

  ctx.prefs
    .add('docDark', true)
    .add('docZoom', { pdf: 1, text: 1 })
    .add('docLeading', 'normal')
    .add('docBarPin', false)
    .add('docMarksPin', false)
    .add('docListPin', false)
    .add('docGrouped', true);
  unstashPos();

  let position: DocApi['position'] = null;
  const create = (): Reader =>
    createReader(ctx, {
      shown(_book, _page, auto) {
        if (on) ctx.nav.note(auto);
      },
      moved(text, ratio) {
        const { book, page } = reader ?? {};
        if (!book || !page) return;
        position = { book: book.id, page: page.name, text, ratio };
        ctx.route.touch('text');
      },
    });
  function enter(target: DocBoot, source: ShowSource): void {
    if (on) return show(target, source);
    reader ??= create();
    show(target, source);
    on = true;
    if (ctx.deck.on) ctx.deck.exit();
    ctx.media.run.handover();
    ctx.transport.stop();
    ctx.flush();
    for (const el of openPopovers(document)) el.hidePopover();
    if (ctx.shelf.open) ctx.shelf.close();
    title = document.title;
    document.title = t('drReader');
    ctx.route.sync();
    ctx.nav?.note();
  }
  function exit(): void {
    if (!on) return;
    on = false;
    reader?.leave();
    document.title = title;
    ctx.route.sync();
    ctx.nav?.note();
  }
  function show({ book: id, page, at }: DocBoot, source: ShowSource): void {
    const book = books.get(id),
      i = book ? pageNumber(book, page) : -1;
    if (!book || i < 0) reader?.clear('missing');
    else reader?.show(book, i, at, source);
  }
  ctx.on('books', () => reader?.check());
  ctx.on('synced', (book, keys) => {
    if (keys.includes('pages') || keys.includes('sources')) reader?.check();
    if (keys.includes('bookmarks')) reader?.marked(book);
  });
  ctx.on('marks', (book) => reader?.marked(book));
  ctx.on('transport', () => reader?.transport());
  ctx.on('lang', () => {
    if (on) document.title = t('drReader');
    reader?.relabel();
  });
  ctx.on('docList', (gone) => {
    reader?.listed();
    if (on && gone) say(fmt('deckListGone', { s: gone }), 8000);
  });
  ctx.route.on((page) => {
    if (ctx.route.base() === 'text') reader?.back();
    else reader?.away();
    if (page === 'text') reader?.focus();
  });

  ctx.doc = {
    list,
    get on() {
      return on;
    },
    open(book, i, at, fresh) {
      if (ctx.expired(book)) return showExpired(ctx, book, () => ctx.doc.open(book, i, at, fresh));
      const page = book.pages[i];
      if (!page || !docKind(page)) return;
      const key = refKey({ book: book.id, page: page.name }),
        { book: b, page: p } = reader ?? {};
      if (fresh && (!b || !p || refKey({ book: b.id, page: p.name }) !== key)) list.opening(book, i);
      enter({ book: book.id, page: page.name, at }, 'open');
    },
    stop: () => reader?.stop(),
    get current() {
      const { book, page, at } = reader ?? {};
      return on && book && page ? { book: book.id, page: page.name, at } : null;
    },
    get position() {
      return position;
    },
    restore: (target) => enter(target, 'history'),
    exit,
    boot(target, opened) {
      enter(target, opened ? 'open' : 'restore');
    },
    leaving(book, opts) {
      if (!book || opts?.auto || opts?.keep || opts?.quiet) return;
      exit();
    },
  };
}
