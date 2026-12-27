import type { Book, Bookmark } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { MarksShared } from './bookmarks.ts';
import { markTarget, resolveMark } from '../core/markcommands.ts';
import { renameMark } from './commands.ts';
import { isDocMark } from '../core/model.ts';
import { rename } from '../ui/rename.ts';

export function install(ctx: Ctx, S: MarksShared): void {
  S.editItem = (item) => {
    const it = S.itemOf(item);
    if (it?.book && it.bm && !isDocMark(it.bm)) edit(item, it.book, it.bm);
  };
  function edit(item: HTMLElement, book: Book, bm: Bookmark): void {
    const target = markTarget(book, bm),
      value = S.name(book, bm);
    rename(item, {
      value,
      placeholder: S.fallback(book, bm),
      label: ctx.t('bmRename'),
      save: async (next) => {
        if (resolveMark(ctx.books, target)) await renameMark(ctx, target, value, next);
      },
    });
  }
}
