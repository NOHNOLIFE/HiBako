import type { Ctx } from '../types/ctx.ts';
import type { Book, Page } from '../types/model.ts';
import { strays } from '../core/press.ts';
import type { MotionApi } from './types.ts';
import { main, showing } from '../ui/dom.ts';
import { stop, tap } from '../ui/dragscroll.ts';
import { step, view } from './session.ts';
import type { TopBar } from '../types/bars.ts';
import { flip } from './single.ts';
import { turnSpan } from '../core/engine.ts';
import { motion } from './motion.ts';
import { limitCue } from '../ui/turncue.ts';
import { middle } from '../ui/middle.ts';
import { onNewWindow } from '../ui/newwin.ts';
import { docCardAt } from '../doc/card.ts';
import { HOT } from '../ui/filepanel.ts';

const mainEl = main as HTMLElement;

let ctx: Ctx, M: MotionApi;
export function screenStep(d: number, showCue = true): boolean {
  if (view.single) return flip(d, undefined, showCue);
  if (d > 0 ? view.atEnd : view.atStart) {
    const r = mainEl.getBoundingClientRect();
    limitCue('y', d, !(view.atStart && view.atEnd), r.left, r.right, 'pull:' + d);
    return false;
  }
  const goal = M.owner === 'turn' ? M.goal : null,
    top = view.top;
  const from = goal != null && (goal - top) * d > 0 ? goal : top;
  M.to(from + d * turnSpan(mainEl.clientHeight), { far: false, owner: 'turn' });
  return true;
}
export function toStart(): void {
  stop();
  if (view.atStart) step(-1);
  else M.to(0, { owner: 'edge' });
}
export function toEnd(): void {
  stop();
  if (view.atEnd) step(1);
  else M.to(view.height, { owner: 'edge' });
}
export function install(c: Ctx, { bar: barEl, show: showBar }: Pick<TopBar, 'bar' | 'show'>): void {
  ctx = c;
  M = ctx.motion = motion(ctx);
  view.go = (pos, i) => M.to(pos, { focus: i, cue: true, keepInView: true, owner: 'thumb' });
  const fileAt = (el: Element): { book: Book; page: Page; node: HTMLElement } | null => {
    const node = el.closest<HTMLElement>('.page[data-name]'),
      name = node?.dataset.name,
      book = view.book;
    const page = name != null && book ? book.pages.find((p) => p.name === name) : null;
    return book && page && node ? { book, page, node } : null;
  };
  mainEl.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest('.mv-bar')) docCardAt(e.target)?.open(e.target, e, false);
  });
  tap(mainEl, (e: MouseEvent, down: PointerEvent) => {
    const target = down.target;
    if (!(target instanceof Element) || strays(down, e as PointerEvent)) return;
    const r = mainEl.getBoundingClientRect();
    if (down.pointerType !== 'mouse' && e.clientY - r.top <= 40) {
      showBar(!showing(barEl));
      return;
    }
    if (target.closest('.media .mv-head')) {
      const f = fileAt(target);
      if (f) ctx.media.queue.opening(f);
      return ctx.deck.enter(f);
    }
    if (docCardAt(target)?.open(target, e, false) || ctx.media.tap(target)) return;
    if (target.closest('.mv-card:has(> .mv-stage)')) return;
    screenStep(e.clientX - r.left < mainEl.clientWidth / 2 ? -1 : 1, false);
  });
  middle(
    mainEl,
    (target) => {
      const f = target.closest(HOT + ',.deck-art,.page.video') ? fileAt(target) : null;
      return f && { ...f, el: f.node.querySelector('.mv-card, video') };
    },
    { deck: { open: (f) => ctx.deck.open(f, { pause: true }) } },
  );
  onNewWindow((target, e) => {
    const panel = target.closest(HOT) && docCardAt(target);
    return panel ? { el: panel.card, kind: 'window', run: () => e && panel.open(target, e, true) } : null;
  });
}
