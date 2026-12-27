import type { Ctx } from '../types/ctx.ts';
import type { Book } from '../types/model.ts';
import type { MarkItem } from '../marks/types.ts';
import { extend } from '../core/lang.ts';
import { t } from '../core/locale.ts';
import { isLong } from '../core/imagecrop.ts';
import { pageKind, shownName } from '../core/model.ts';
import { fileChip } from '../media/art.ts';
import { markTarget, resolveMark } from '../core/markcommands.ts';
import type { MarkTarget } from '../core/markcommands.ts';
import { markIndex, pageMarks } from '../marks/list.ts';
import { make } from '../ui/dom.ts';
import { hoverGate } from '../ui/hoverintent.ts';
import { hidePeek, showPeek } from '../ui/peekpop.ts';
import type { PeekOwner } from '../ui/peekpop.ts';
import { chip, nameBar, slot, tileRoot } from '../ui/tilekit.ts';
import { seekLine } from '../ui/seekline.ts';

extend({
  rbProgress: ['Reading progress', '阅读进度', '読書の進捗', '읽기 진행'],
});

export interface ReadBarOptions {
  seek: HTMLElement;
  info: HTMLElement;
  showing(): boolean;
}
export interface ReadBar {
  readonly bar: HTMLElement;
  sync(): void;
}

const OWNER = 'seekbar',
  NEAR = 9,
  BUCKETS = 400;
const clamp = (v: number): number => Math.min(1, Math.max(0, v));

export function readBar(ctx: Ctx, { seek, info, showing }: ReadBarOptions): ReadBar {
  const { view } = ctx;
  const line = seekLine(t('rbProgress')),
    pos = make('span', 'cb-pos'),
    text = make('span', 'cb-pos-t');
  line.bar.setAttribute('aria-valuemax', '100');
  pos.append(text);
  seek.append(line.bar);
  info.append(pos);

  const targetOf = (r: number) => view.seekAt(r);

  let held: number | null = null;
  function paint(): void {
    const p = view.position(),
      r = held ?? p?.ratio ?? 0,
      n = p ? String(p.n).length : 0,
      msg = p ? `${!view.single && view.atEnd ? p.n : p.i + 1} / ${p.n} · ${Math.round(r * 100)}%` : '';
    line.paint(r);
    line.bar.setAttribute('aria-valuenow', String(Math.round(r * 100)));
    line.bar.setAttribute('aria-valuetext', msg);
    if (text.textContent !== msg) text.textContent = msg;
    const room = p ? `${'0'.repeat(n)} / ${'0'.repeat(n)} · 100%` : '';
    if (pos.dataset.room !== room) pos.dataset.room = room;
  }

  interface Node extends HTMLButtonElement {
    _target?: MarkTarget;
    _r?: number;
  }
  let drawn: { items: readonly MarkItem[]; scale: number[]; book: Book | null } | null = null,
    nodes: Node[] = [];
  function marks(): void {
    const book = view.book,
      scale = view.weights;
    if (!book || !scale.at(-1)) {
      if (nodes.length) line.marks.replaceChildren();
      nodes = [];
      drawn = null;
      return;
    }
    const items = markIndex(book).items;
    if (drawn?.items === items && drawn.scale === scale && drawn.book === book) return;
    drawn = { items, scale, book };
    const seen = new Set<number>(),
      out: Node[] = [];
    for (const x of items) {
      if (x.i < 0 || view.folded?.hide[x.i]) continue;
      const r = view.progressAt(x.i, x.bm.f ?? 0.5, 'x' in x.bm ? x.bm.x : undefined),
        k = Math.round(r * BUCKETS);
      if (seen.has(k)) continue;
      seen.add(k);
      const b: Node = make('button', 'mv-mk mark');
      b.tabIndex = -1;
      b.style.left = r * 100 + '%';
      b._target = markTarget(book, x.bm);
      b._r = r;
      b.dataset.mark = x.bm.id;
      b.setAttribute('aria-label', ctx.marks.where(book, x));
      out.push(b);
    }
    nodes = out;
    line.marks.replaceChildren(...out);
  }
  function nearest(clientX: number): Node | null {
    const box = line.bar.getBoundingClientRect();
    let best: Node | null = null,
      gap = NEAR;
    for (const b of nodes) {
      const d = Math.abs(clientX - (box.left + (b._r ?? 0) * box.width));
      if (d < gap) ((gap = d), (best = b));
    }
    return best;
  }

  const owner: PeekOwner = { cls: 'rb-peek', hide };
  let shown: Book['pages'][number] | undefined,
    tile: HTMLElement = make('div'),
    pic = tile,
    size: [w: number, h: number] | null = null;
  function fill(book: Book, i: number): void {
    const page = book.pages[i],
      kind = pageKind(page),
      node = tileRoot(make('div'), { kind: 'page', av: kind }),
      n = pageMarks(book).get(i)?.n;
    ctx.pic.drop(pic);
    tile = node;
    pic = slot(node, 'bk');
    size = page.w && page.h ? [page.w, page.h] : null;
    const bl = slot(node, 'bl');
    bl.append(chip(null, String(i + 1)));
    if (n) bl.append(chip('bookmark', String(n), { tone: 'mark', fill: true, keep: 'text' }));
    if (kind !== 'image') slot(node, 'br').append(fileChip(page));
    nameBar(node, { main: shownName(page) });
    ctx.pic.show(pic, book, page, {
      frame: 'pan',
      ready(w, h) {
        if (page !== shown || size) return;
        if (w && h) size = [w, h];
        peek(pointerX);
      },
    });
  }
  const gate = hoverGate(() => peek(pointerX));
  function hide() {
    gate.stop();
    hidePeek(owner);
    shown = undefined;
    ctx.pic.drop(pic);
  }
  let pointerX = 0;
  function peek(clientX: number) {
    pointerX = clientX;
    const book = view.book;
    const node = down ? down.mark : nearest(clientX);
    const mark = node?._target;
    const m = mark && book && markIndex(book).entry(mark.id);
    const to = m ? { i: m.i, f: m.bm.f, x: 'x' in m.bm ? m.bm.x : undefined } : targetOf(ratioAt(clientX));
    if (!to || !book?.pages[to.i]) return hide();
    const { i, x, f } = to,
      page = book.pages[i];
    if (page !== shown) {
      shown = page;
      fill(book, i);
    }
    const local = view.local(i, true);
    const axis = local?.axis ?? (size && isLong(...size) && size[1] > size[0] ? 'y' : null);
    const y =
      local?.axis === 'y' ? clamp(((f ?? 0) * (local.max + local.span) - local.span / 2) / local.max) : (f ?? 0);
    pic.style.setProperty(
      '--pos',
      axis === 'x' ? (x ?? 0) * 100 + '% center' : axis === 'y' ? 'center ' + y * 100 + '%' : 'center',
    );
    showPeek(owner, line.bar, clientX, { pic: tile, ratio: size ? size[0] / size[1] : 1 / ctx.pic.ratio(book, page) });
  }
  line.bar.addEventListener('pointerleave', () => {
    if (!down) hide();
  });

  const goto = (r: number, instant: boolean): void => {
    const to = targetOf(clamp(r));
    if (to != null) ctx.motion.to(to, { owner: OWNER, instant, far: true, focus: to.i });
  };
  const ratioAt = (x: number): number => {
    const box = line.bar.getBoundingClientRect();
    return box.width ? clamp((x - box.left) / box.width) : 0;
  };
  let down: { id: number; x: number; mark: Node | null } | null = null;
  line.bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !view.weights.at(-1)) return;
    view.freezeScale(true);
    peek(e.clientX);
    e.preventDefault();
    line.bar.setPointerCapture(e.pointerId);
    const mark = nearest(e.clientX);
    down = { id: e.pointerId, x: e.clientX, mark };
    if (!mark) {
      held = ratioAt(e.clientX);
      goto(held, false);
      paint();
    }
  });
  line.bar.addEventListener('pointermove', (e) => {
    if (!down) {
      if (shown) return peek(e.clientX);
      pointerX = e.clientX;
      return gate.arm(line.bar, { moved: true });
    }
    if (down.id !== e.pointerId) return;
    if (down.mark) {
      if (Math.abs(e.clientX - down.x) < 4) return;
      down.mark = null;
    }
    peek(e.clientX);
    held = ratioAt(e.clientX);
    goto(held, true);
    paint();
  });
  const release = (e: PointerEvent, commit: boolean): void => {
    if (!down || down.id !== e.pointerId) return;
    const d = down;
    down = null;
    held = null;
    view.freezeScale(false);
    hide();
    const target = d.mark?._target;
    if (commit && target && target.book === ctx.current && resolveMark(ctx.books, target)) {
      const x = markIndex(target.book).entry(target.id);
      if (x && x.i >= 0) ctx.marks.seat(x.i, x.bm);
    }
    paint();
  };
  line.bar.addEventListener('pointerup', (e) => release(e, true));
  line.bar.addEventListener('pointercancel', (e) => release(e, false));
  line.bar.addEventListener('lostpointercapture', (e) => release(e, false));

  function sync(): void {
    if (!showing()) return;
    marks();
    paint();
  }
  view.onScroll(() => showing() && paint());
  ctx.on('controlbar', (on: boolean, _reason?: 'pin') => (on ? sync() : hide()));
  ctx.on('select', () => {
    hide();
    down = null;
    held = null;
    view.freezeScale(false);
    drawn = null;
    setTimeout(sync);
  });
  let laid = 0;
  ctx.on('layout', () => {
    if (!showing() || laid) return;
    laid = requestAnimationFrame(() => {
      laid = 0;
      sync();
    });
  });
  ctx.on('marks', () => sync());
  ctx.on('synced', (book, keys) => book === ctx.current && keys.includes('bookmarks') && sync());
  ctx.on('lang', () => {
    line.bar.setAttribute('aria-label', t('rbProgress'));
    sync();
  });
  return { bar: line.bar, sync };
}
