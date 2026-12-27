import type { Page, Seconds } from '../types/model.ts';
import type { Ctx } from '../types/ctx.ts';
import type { AddToItem, MarkPos, RangeFront } from './types.ts';
import type { MediaPlayer } from './bookmarks.ts';
import { extend } from '../core/lang.ts';
import { rangeItems } from '../core/range.ts';
import { showCue } from '../ui/cue.ts';
import { say, sayKey } from '../ui/dom.ts';
import { closeCollect } from './collect.ts';
import { pageList } from '../core/model.ts';

extend({
  rangeFront: [
    'Start set. Press again at the end',
    '已标记起点，到终点再按一次',
    '始点を置きました。終点でもう一度押してください',
    '시작점을 표시했습니다. 끝점에서 한 번 더 누르세요',
  ],
  rangeMoved: [
    'Range start moved to this book',
    '起点已改到这本书的当前位置',
    '始点をこの本の現在位置に移しました',
    '시작점을 이 책의 현재 위치로 옮겼습니다',
  ],
  rangeNone: [
    'Can’t mark here: centre an image on the screen, or pick a media file',
    '这里不能标记：请让屏幕中央是图片，或选中一个媒体',
    'ここではマークできません：画面中央に画像を置くか、メディアを選んでください',
    '여기서는 표시할 수 없습니다. 화면 중앙에 이미지를 두거나 미디어를 선택하세요',
  ],
});

export function install(ctx: Ctx): void {
  const { t } = ctx;
  const playerApi = (): { duration(p: MediaPlayer): Seconds | null | undefined } => ctx.player.api;
  let front: RangeFront | null = null;
  const set = (v: RangeFront | null): void => {
    front = v;
    ctx.emit('range');
    if (!v) closeCollect();
  };
  const durOf = (page: Page): Seconds | undefined => {
    const p = (ctx.player?.list() as MediaPlayer[] | undefined)?.find((x) => x.page === page);
    return (p && playerApi().duration(p)) || page.d;
  };
  const posOf = (x: RangeFront): MarkPos => (x.t != null ? { t: x.t } : { f: x.f ?? 0 });
  async function mark(player?: unknown): Promise<boolean> {
    const p = (player as MediaPlayer | undefined) ?? undefined,
      book = p ? p.book : ctx.current,
      at = ctx.marks.target(p);
    if (!book || ctx.books.get(book.id) !== book || !at) {
      sayKey('rangeNone');
      return false;
    }
    const where = ctx.marks.spotHere(p);
    if (where) showCue(where, { flash: true, tone: 'virt' });
    const pos: MarkPos = at.player ? { t: at.t } : { f: at.f },
      from = front && front.book === book ? pageList(book).indexOf(front.page) : -1;
    if (from < 0) {
      const moved = !!front && front.book !== book;
      set({ book, page: book.pages[at.i], ...pos });
      say(t(moved ? 'rangeMoved' : 'rangeFront'));
      return true;
    }
    const items = rangeItems(
      book.pages,
      { i: from, ...posOf(front!) },
      { i: at.i, ...pos },
      { hidden: (i) => ctx.fold.hidden(i), dur: durOf },
    ).map(({ i, a, b }): AddToItem => ({
      book,
      page: book.pages[i],
      ...(a != null && { a }),
      ...(b != null && { b }),
    }));
    const done = await ctx.addTo.open(items, { title: ctx.title(book) });
    if (done && front) set(null);
    return !!done;
  }
  ctx.range = {
    mark,
    front: () => front,
    clear() {
      if (front) set(null);
    },
    jump() {
      if (!front) return;
      const { book, page } = front;
      if (book !== ctx.current) ctx.select(book);
      const i = ctx.current === book ? pageList(book).indexOf(page) : -1;
      if (i >= 0 && ctx.marks.starts()) ctx.marks.seat(i, posOf(front));
    },
  };
  ctx.on('marks', (book) => {
    if (front && front.book === book && !pageList(book).includes(front.page)) set(null);
  });
  ctx.on('books', () => {
    if (front && !ctx.books.has(front.book.id)) set(null);
  });
  const cards = (): void => ctx.player?.refresh?.();
  ctx.on('range', cards);
  ctx.on('select', () => {
    if (front) cards();
  });
}
