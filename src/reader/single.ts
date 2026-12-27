import type { Ctx } from '../types/ctx.ts';
import type { Axis } from '../core/readingLayout.ts';
import { lockAxis, slopOf } from '../core/press.ts';
import { hold, sideways, stop as stopFling } from '../ui/dragscroll.ts';
import { swallowClick } from '../ui/press.ts';
import { sampleOf } from '../ui/slide.ts';
import type { Hold, Track } from '../ui/slide.ts';
import { hitEdge, softPan, stopPan } from './pan.ts';
import { bookEdge, cue } from './turn.ts';
import { EDGE_REST, pullTurn, TURN_PULL } from '../ui/turncue.ts';
import { view } from './session.ts';

let ctx: Ctx;
export const index = () => (view.single ? view.selected : -1);
export function go(i: number, back = false, showCue = false): boolean {
  if (!view.single || i < 0 || !view.book?.pages[i] || view.folded?.hide[i]) return false;
  const last = index();
  const axis = back && !view.hasPan(i) && view.local(i)?.axis;
  ctx.motion.to(
    { i, ...(axis === 'y' ? { f: 1 } : axis === 'x' ? { x: view.rtl ? 0 : 1 } : {}) },
    { owner: 'single', focus: i, cue: showCue },
  );
  return last !== index();
}
export function flip(d: number, axis?: Axis, showCue = true): boolean {
  const next = view.navigate(d, axis);
  if (next < 0 && !axis) hitEdge(view, view.selected, 'y', d);
  return go(next, d < 0, showCue);
}
export function install(c: Ctx): void {
  ctx = c;
  const main = view.main;
  let lastWheel = -Infinity,
    acc = 0,
    turned = false;
  const wheel = (e: WheelEvent) => {
    if (
      !view.book ||
      e.ctrlKey ||
      !e.deltaY ||
      Math.abs(e.deltaX) > Math.abs(e.deltaY) ||
      (e.target instanceof Element && e.target.closest('[popover]'))
    )
      return;
    e.preventDefault();
    if (e.timeStamp - lastWheel > 160) {
      acc = 0;
      turned = false;
    }
    lastWheel = e.timeStamp;
    if (turned) return;
    if (!e.deltaMode && (acc || Math.abs(e.deltaY) < 50)) {
      acc += e.deltaY;
      if (Math.abs(acc) < 50) return;
      turned = true;
    }
    flip(Math.sign(e.deltaY), undefined, false);
  };
  const apply = () => {
    if (view.single !== ctx.transport.single) ctx.motion.stop();
    view.setSingle(ctx.transport.single);
    if (view.single) main.addEventListener('wheel', wheel, { passive: false });
    else main.removeEventListener('wheel', wheel);
  };
  apply();
  ctx.on('transport', (field) => {
    if (field === 'single') apply();
  });
  ctx.single = {
    get active() {
      return view.single;
    },
    index,
    go,
    next: () => flip(1),
    prev: () => flip(-1),
  };
  main.addEventListener('click', (e) => {
    const b = e.target instanceof Element && e.target.closest<HTMLElement>('[data-pan]');
    if (!b) return;
    const i = Number(b.closest<HTMLElement>('.page')?.dataset.n) - 1;
    if (view.single && index() !== i) go(i);
    else ctx.media.land(i);
    softPan(view, i, Number(b.dataset.pan));
  });
  const pageAt = (e: PointerEvent) =>
    e.target instanceof Element && main.contains(e.target) ? e.target.closest<HTMLElement>('.page') : null;
  let panned = -Infinity;
  function panTrack(i: number, at: number): Track {
    const { activity } = view;
    return {
      el: main,
      key: i,
      live: () => view.activity === activity && (!view.single || index() === i),
      by(d) {
        const l = view.local(i);
        if (!l) return 0;
        const got = Math.max(0, Math.min(l.max, (at += d))) - l.offset;
        if (view.pan(i, got)) panned = performance.now();
        return got;
      },
    };
  }
  sideways({
    grab(e) {
      const el = pageAt(e);
      if (!el || view.single || e.button !== 0) return null;
      const i = Number(el.dataset.n) - 1,
        l = view.local(i);
      if (!l) return null;
      let started = false;
      return {
        el,
        track: panTrack(i, l.offset),
        move() {
          if (started) return;
          started = true;
          stopPan();
          ctx.media.land(i);
        },
        end() {},
        cancel() {},
      };
    },
  });
  main.addEventListener('pointerdown', (down) => {
    if (
      !view.single ||
      !down.isPrimary ||
      down.button !== 0 ||
      down.ctrlKey ||
      down.metaKey ||
      down.defaultPrevented ||
      !(down.target instanceof Element) ||
      down.target.closest('[data-nodrag],button,input')
    )
      return;
    const el = pageAt(down);
    if (!el && down.target !== main && down.target !== view.panes[0].strip) return;
    const i = el ? Number(el.dataset.n) - 1 : index(),
      l = view.local(i);
    const generation = view.activity,
      rested = performance.now() - panned > EDGE_REST;
    let axis: Axis | undefined,
      pull: ReturnType<typeof cue> | undefined,
      slide: Hold | undefined,
      side = 0;
    function move(e: PointerEvent) {
      if (e.pointerId !== down.pointerId) return;
      if (view.activity !== generation || !e.buttons || ctx.transport.boost > 1) return cancel();
      const dx = down.clientX - e.clientX,
        dy = down.clientY - e.clientY;
      if (!axis) {
        axis = lockAxis(dx, dy, slopOf(e.pointerType)) ?? undefined;
        if (!axis) return;
        stopPan();
        if (index() === i) ctx.media.land(i);
        else if (l) go(i);
        main.setPointerCapture(down.pointerId);
        if (l?.axis === axis) slide = hold(sampleOf(down), { [axis]: panTrack(i, l.offset) });
      }
      const delta = axis === 'x' ? dx : dy;
      let extra = delta;
      if (l?.axis === axis) {
        const now = view.local(i);
        if (!now) return cancel();
        const aim = l.offset + delta;
        slide?.add(e);
        extra = aim - Math.max(0, Math.min(now.max, aim));
      }
      const d = Math.sign(extra);
      if (!d || (side && side !== d)) {
        pull?.end();
        pull = undefined;
        return;
      }
      if (l?.axis === axis && !(rested && (d > 0 ? l.offset >= l.max - 1 : l.offset <= 1))) {
        if (!side) hitEdge(view, i, axis, d);
        side = d;
        return;
      }
      const book = axis === 'y' && bookEdge(d, true);
      if (!book && view.navigate(d) < 0) return;
      side = d;
      pull ??= cue(ctx, axis, d, book, () => flip(d, undefined, false));
      pull.update(Math.abs(extra) / (book ? TURN_PULL : 56));
    }
    function cancel() {
      finish();
    }
    function release(e: PointerEvent) {
      if (e.pointerId === down.pointerId)
        finish(e.type === 'pointerup' && view.activity === generation ? e : undefined);
    }
    function finish(commit?: PointerEvent) {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('blur', cancel);
      if (axis && commit) swallowClick();
      if (commit && !pull) slide?.end(commit);
      else slide?.drop();
      pull?.end(!!commit);
    }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', cancel);
  });
  continuousPull(main);
}

function continuousPull(main: HTMLElement) {
  pullTurn(main, {
    start(t) {
      if (view.single || !view.book) return null;
      const generation = view.activity;
      return {
        top: view.top,
        max: () => view.max,
        live: () => generation === view.activity && ctx.transport.boost === 1,
        commit: (d) => bookEdge(d) && stopFling(),
      };
    },
    cue: (d) => cue(ctx, 'y', d, true),
  });
}
