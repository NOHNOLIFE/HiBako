import type { Ctx } from '../types/ctx.ts';
import type { Book, BookId } from '../types/model.ts';
import type { Handoff } from '../core/handoff.ts';
import { extend } from '../core/lang.ts';
import { noteLost, wasExpired } from '../core/lostlog.ts';
import { isLost } from '../core/status.ts';
import { safe } from '../ui/dom.ts';
import { banner } from '../ui/banner.ts';

extend({
  stale: [
    'Some books are unavailable. See “Missing”.',
    '有书找不到了，请查看「失效书籍」',
    '利用できない本があります。「見つからない本」を確認してください。',
    '사용할 수 없는 책이 있습니다. 「찾을 수 없는 책」을 확인하세요.',
  ],
  locate: ['View', '查看', '表示', '보기'],
});

export function showExpired(ctx: Ctx, book: Book, again?: () => void): void {
  if (!isLost(book)) return void ctx.regain(book).then((ok) => ok && again?.());
  ctx.shelfGo('expired', book.id);
  ctx.route.go('library');
}

let held: { book: Book; target: Handoff; go: () => void } | null = null;
export const waiting = () => held;
export function waitAccess(ctx: Ctx, book: Book, target: Handoff, again: () => void): void {
  const me = {
    book,
    target,
    go: safe(async () => {
      if (!(await ctx.regain(book)) || held !== me) return;
      held = null;
      again();
    }),
  };
  held = me;
  ctx.select(null, { auto: true });
}

export function install(ctx: Ctx) {
  ctx.on('select', (book) => {
    if (book) held = null;
  });
  const viewing = () => ctx.shelf.open && ctx.shelfView() === 'expired';
  let known: Set<BookId> | undefined;
  let settled = false;
  let timer = 0;
  const notice = banner({
    id: 'expiredNotice',
    icon: 'alert',
    text: 'stale',
    float: true,
    actions: [
      {
        key: 'locate',
        primary: true,
        run() {
          const id = ctx.shelfAnchor();
          const book = id && ctx.books.get(id);
          if (book) showExpired(ctx, book);
        },
      },
      { key: 'close', iconOnly: true, icon: 'close', run: hide },
    ],
  });
  function hide() {
    clearTimeout(timer);
    notice.hide();
  }
  function arm() {
    clearTimeout(timer);
    timer = setTimeout(hide, 8000);
  }
  notice.el.addEventListener('pointerenter', () => clearTimeout(timer));
  notice.el.addEventListener('pointerleave', arm);
  function entered() {
    if (viewing()) hide();
  }
  ctx.route.on(entered);
  ctx.on('shelfview', entered);
  function check(done = false) {
    if (!ctx.started) return;
    settled ||= done;
    known ??= new Set(wasExpired());
    const gone = new Set<BookId>();
    let added = false;
    if (held && (!ctx.books.has(held.book.id) || ctx.current)) held = null;
    if (held && !ctx.expired(held.book) && ctx.route.current() === 'reader') held.go();
    const cur = ctx.current;
    if (cur && ctx.expired(cur) && !isLost(cur))
      waitAccess(ctx, cur, { book: cur.id }, () => ctx.select(cur, { keep: true }));
    for (const b of ctx.books.values())
      if (isLost(b)) {
        gone.add(b.id);
        if (!known.has(b.id)) added = true;
      }
    const same = !added && known.size === gone.size;
    if (!same) known = settled ? gone : new Set([...known, ...gone]);
    noteLost(ctx.books, known);
    if (same) return;
    const page = ctx.route.base(),
      track = ctx.media.track(),
      doc = ctx.doc.current;
    const id =
      page === 'player' ? track?.book.id : page === 'text' ? doc?.book : page === 'reader' ? ctx.current?.id : null;
    const lost = id && gone.has(id) && ctx.books.get(id);
    if (lost) showExpired(ctx, lost);
    else ctx.redrawShelf();
    if (doc && gone.has(doc.book)) ctx.doc.exit();
    if (ctx.current && gone.has(ctx.current.id)) ctx.select(null, { auto: true });
    if (!gone.size || viewing()) hide();
    else if (added && notice.el.hidden) {
      notice.show();
      arm();
    }
  }
  ctx.on('books', () => check());
  return check;
}
