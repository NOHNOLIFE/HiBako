import type { Ctx } from '../types/ctx.ts';
import type { Book, BookId, Page } from '../types/model.ts';
import type { FoundPic, PicOptions } from './types.ts';
import { bookOfKey, coverSig } from '../core/covers.ts';
import { docKind, docLabel, pageKind } from '../core/model.ts';
import { originOf } from '../core/virtual.ts';
import { firstPage } from '../doc/preview.ts';
import { imageJob, release } from '../reader/imagequeue.ts';
import { pageKey } from '../reader/thumbs.ts';
import { fog } from '../ui/ambient.ts';
import { blank, loadPic } from '../ui/pic.ts';
import type { BlankKind } from '../ui/pic.ts';
import { finder } from './find.ts';

interface Shown {
  book: Book;
  page: Page | null;
  opts: PicOptions;
  turn: number;
}
export function install(ctx: Ctx): void {
  const { find, borrowed, learn, ratio, measure, pending, giveUp } = finder(ctx),
    shown = new WeakMap<Element, Shown>(),
    sigs = new Map<BookId, string>();

  function blankOf(page: Page | null): BlankKind {
    if (!page) return 'book';
    const kind = pageKind(page);
    if (kind === 'audio' || kind === 'video') return kind;
    return docKind(page) === 'pdf' ? 'pdf' : docLabel(page) === 'MD' ? 'md' : 'txt';
  }
  function draw(box: HTMLElement, s: Shown): void {
    const { book, page } = s,
      from = page ? originOf(book, page)?.book : book,
      turn = ++s.turn,
      live = (): boolean => shown.get(box) === s && s.turn === turn;
    if (from) {
      box.dataset.pic = from.id;
      sigs.set(from.id, coverSig(from));
    }
    const put = async (pic: FoundPic | null): Promise<void> => {
      if (!live()) return;
      if (s.opts.fog) return fog(box, pic?.url ?? null);
      await loadPic(box, pic?.url, { mid: !page && !!book.customCover });
      if (live() && page && learn(page, pic)) s.opts.ready?.();
    };
    if (page && docKind(page) === 'pdf')
      return firstPage(
        ctx,
        book,
        page,
        () => live() && box.isConnected,
        (pic) => void (pic ? put(pic) : borrowed(book, page).then(put)),
      );
    if (page && pageKind(page) === 'audio' && !s.opts.fog) ctx.artwork.watch(box, book, page);
    void find(book, page).then(put);
  }
  function show(box: HTMLElement, book: Book, page: Page | null = null, opts: PicOptions = {}): void {
    const { away = 0, frame } = opts,
      kind = page && pageKind(page);
    let s = shown.get(box);
    const fresh = s?.book !== book || s.page !== page;
    if (fresh) {
      if (away >= 1) return;
      if (s) drop(box);
      box.classList.remove('no-pic');
      shown.set(box, (s = { book, page, opts, turn: 0 }));
      if (frame) box.dataset.frame = frame;
    } else s!.opts = opts;
    if (kind !== 'image' && !opts.fog) blank(box, blankOf(page), book);
    if (page && kind === 'image')
      return imageJob(
        box,
        (variant) => ctx.resolver.openImage(book, page, { variant }),
        frame ? 6 : away ? 10 : 8,
        frame ? 'whole' : true,
        (w, h) => s!.opts.ready?.(w, h),
        () => {
          giveUp(page);
          blank(box, 'bad');
          s!.opts.fail?.();
        },
        pageKey(book, page),
        () => ctx.resolver.stat(book, page),
      );
    if (page && kind === 'video')
      return ctx.frames.show(box, book, page, !away, (pic) => {
        if (!pic) giveUp(page);
        if (!pic || learn(page, pic)) s!.opts.ready?.();
      });
    if (fresh) draw(box, s!);
  }
  function drop(box: Element): void {
    shown.delete(box);
    release(box);
  }
  function refresh(root: ParentNode, id?: BookId): void {
    for (const box of root.querySelectorAll<HTMLElement>(id ? `[data-pic="${CSS.escape(id)}"]` : '[data-pic]')) {
      const s = shown.get(box);
      if (s) draw(box, s);
    }
  }

  const timers = new Map<BookId, ReturnType<typeof setTimeout>>();
  function changed(id: BookId): void {
    sigs.delete(id);
    if (timers.has(id)) return;
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        sigs.delete(id);
        const b = ctx.books.get(id);
        if (b) ctx.emit('cover', b);
      }),
    );
  }
  ctx.on('thumbs', (keys) => {
    for (const k of keys) {
      const id = bookOfKey(k) ?? (k.includes(':art:') ? k.slice(0, k.indexOf(':art:')) : null);
      if (id) changed(id);
    }
  });
  ctx.on('synced', (b, keys) => {
    if (keys?.some((k) => k === 'customCover' || k === 'fp') && sigs.get(b.id) !== coverSig(b)) changed(b.id);
  });
  ctx.on('cover', (b) => refresh(document, b.id));
  ctx.pic = {
    show,
    find(book, page, signal) {
      if (book && !page) sigs.set(book.id, coverSig(book));
      return find(book, page, signal);
    },
    ratio,
    measure,
    pending,
    drop,
    refresh: (root) => refresh(root),
  };
  ctx.coverChanged = changed;
}
