import type { Ctx } from '../types/ctx.ts';
import type { Book, Page } from '../types/model.ts';
import type { FoundPic, PicItem } from './types.ts';
import { withTimeout } from '../core/async.ts';
import { HEAD_BYTES } from '../core/match.ts';
import { pageKind } from '../core/model.ts';
import { settled } from '../reader/imagequeue.ts';

const LANES = 4,
  WAIT = 3000;

async function headSize(ctx: Ctx, book: Book, page: Page): Promise<[w: number, h: number] | null> {
  const head = await ctx.resolver.openHead(book, page, HEAD_BYTES),
    url = URL.createObjectURL(new Blob([await head.bytes()])),
    img = new Image();
  try {
    await new Promise((ok, no) => {
      img.onload = ok;
      img.onerror = no;
      img.src = url;
    });
    return img.naturalWidth ? [img.naturalWidth, img.naturalHeight] : null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function presizer(
  ctx: Ctx,
  o: {
    known(page: Page): boolean;
    stored(book: Book, page: Page): Promise<FoundPic | null>;
    learn(page: Page, pic: FoundPic): boolean;
  },
) {
  const tried = new WeakSet<Page>();
  return async function measure<T extends PicItem>(items: readonly T[]): Promise<T[]> {
    const todo = items.filter(
      ({ book, page }) =>
        !o.known(page) && !tried.has(page) && !page.bad && !ctx.expired(book) && !ctx.packPass.locked(book),
    );
    if (!todo.length) return [];
    await settled();
    const found: [T, () => boolean][] = [],
      queue = todo.values();
    async function look(it: T): Promise<void> {
      const { book, page } = it;
      if (pageKind(page) !== 'image') {
        const pic = await o.stored(book, page);
        if (pic) found.push([it, () => o.learn(page, pic)]);
        return;
      }
      const size = await headSize(ctx, book, page);
      if (size) found.push([it, () => !o.known(page) && !!([page.w, page.h] = size)]);
    }
    await Promise.all(
      Array.from({ length: LANES }, async () => {
        for (const it of queue) {
          tried.add(it.page);
          await withTimeout(look(it), WAIT).catch(() => {});
        }
      }),
    );
    await settled();
    return found.filter(([, apply]) => apply()).map(([it]) => it);
  };
}
