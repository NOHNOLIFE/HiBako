import type { Ctx } from '../types/ctx.ts';
import { main, safe, openDialog, sayKey } from '../ui/dom.ts';
import { current, flush } from './session.ts';
import { actions } from './actions.ts';
import { screenStep, toStart, toEnd } from './nav.ts';
import { flip } from './single.ts';
import { geometry } from './autoscroll.ts';
import { cruise, holdSpeed, tapStop, travel, turnClock } from '../core/engine.ts';
import { targetInView } from '../core/selection.ts';

import { hitEdge, softPan, stopPan } from './pan.ts';
import { bookEdge, cue } from './turn.ts';
import { holdLimit, holdTurn } from '../ui/turncue.ts';
import { isTyping } from '../ui/keyfocus.ts';

const mainEl = main as HTMLElement;

let ctx: Ctx;
let hold: KeyboardEvent | null = null,
  frame = 0;
let tap: (() => void) | null = null,
  seeking = false;
let boundary: ReturnType<typeof holdTurn> | null = null;
let walkGoal: { book: NonNullable<Ctx['current']>; i: number } | null = null;
const TAP_MS = 180;
export const navigating = () => hold != null && !seeking;
function stop(): void {
  hold = null;
  holdLimit(false);
  tap = null;
  cancelAnimationFrame(frame);
  boundary?.stop();
  boundary = null;
  if (seeking) ctx.pageHold.stop();
  seeking = false;
}

function navigate(e: KeyboardEvent, d: number, axis: 'x' | 'y'): void {
  const view = ctx.view,
    focus = ctx.media.focus(),
    i = focus?.i ?? -1;

  hold = e;
  const start = performance.now(),
    activity = view.activity;
  let last = start;
  const loop = (tick: (now: number) => boolean) => {
    const next = (now: number) => {
      if (hold !== e || ctx.deck.on || ctx.doc.on || openDialog() || activity == null || view.activity !== activity)
        return stop();
      if (tick(now)) frame = requestAnimationFrame(next);
    };
    frame = requestAnimationFrame(next);
  };
  if (e.shiftKey) {
    if (axis === 'y') stopPan();
    const due = turnClock(start, view.single && axis === 'y' ? 280 : undefined);
    const turn = () => {
      if (axis === 'x') {
        if (ctx.media.focus()?.page !== focus?.page || !view.local(i)) return false;
        softPan(view, i, d);
        return true;
      }
      return screenStep(d);
    };
    if (turn()) loop((now) => !due(now) || turn());
    return;
  }
  stopPan();
  const armed = axis === 'y' && bookEdge(d);
  const edge = (now: number) => {
    if (!armed) {
      hitEdge(view, ctx.media.focus()?.i ?? i, axis, d, true);
      return false;
    }
    return (boundary ??= holdTurn(() => cue(ctx, 'y', d, true))).tick(now);
  };
  const normal = () => (view.single ? flip(d, axis) : screenStep(d));
  const l = view.local(i);
  const media = focus?.kind === 'audio' || focus?.kind === 'video';
  const canPan = l?.axis === axis && (d > 0 ? l.offset < l.max : l.offset > 0);
  if (axis === 'x' && media) {
    tap = normal;
    loop((now) => {
      if (tap) {
        if (ctx.media.focus()?.page !== focus?.page) {
          tap = null;
          return false;
        }
        if (now - start < 550) return true;
        tap = null;
        seeking = ctx.pageHold.start(d);
        if (!seeking) sayKey('seekUnavailable');
        return seeking;
      }
      if (seeking && ctx.media.focus()?.page !== focus?.page) {
        stop();
        return false;
      }
      return true;
    });
    return;
  }
  if (axis === 'x' && !view.single && !canPan) {
    const due = turnClock(start);
    screenStep(d);
    loop((now) => !due(now) || screenStep(d));
    return;
  }
  if (!view.single && axis === 'y') {
    const book = ctx.current;
    const slidingWalk = !!book && ctx.motion.sliding && ctx.motion.owner === 'walk' && walkGoal?.book === book;
    const chainedFrom = slidingWalk ? walkGoal!.i : null;
    const sameWalkDir = slidingWalk && ctx.motion.goal != null && (ctx.motion.goal - view.top) * d > 0;
    if (slidingWalk && !sameWalkDir) ctx.motion.stop('walk');
    const startFocus = chainedFrom ?? (i >= 0 ? i : -1);
    const predict = () => {
      const geo = geometry(ctx);
      if (!geo) return null;
      const hit = tapStop({
        mode: geo.mode,
        stops: geo.stops,
        from: startFocus,
        c: view.top + geo.H / 2,
        viewTop: view.top,
        viewBottom: view.top + geo.H,
        dir: d,
      });
      return hit ? { geo, hit } : null;
    };
    const inPlace = (geo: NonNullable<ReturnType<typeof geometry>>, hit: { i: number; to: number }) => {
      const s = view.panes[0].starts,
        goalTop = Math.min(Math.max(0, view.max), Math.max(0, hit.to - geo.H / 2));
      return d * (goalTop - view.top) <= 0.5 || targetInView(s[hit.i], s[hit.i + 1], view.top, view.top + geo.H);
    };
    const first = predict();
    const firstStay = first ? inPlace(first.geo, first.hit) : false;
    const capTop = !first
      ? null
      : firstStay
        ? view.top
        : Math.min(Math.max(0, view.max), Math.max(0, first.hit.to - first.geo.H / 2));
    tap = () => {
      if (performance.now() - start < TAP_MS) {
        const next = first ?? predict();
        if (next) {
          const { geo, hit } = next,
            stay = next === first ? firstStay : inPlace(geo, hit),
            target = (walkGoal = { book: geo.book, i: hit.i });
          ctx.motion.to(stay ? { i: hit.i, f: 0.5 } : hit.to - geo.H / 2, {
            focus: hit.i,
            keepInView: stay,
            owner: 'walk',
            done() {
              if (walkGoal === target) walkGoal = null;
              if (ctx.current !== geo.book) return;
              const page = geo.book.pages[hit.i],
                run = ctx.media.run;
              if (ctx.transport.mode !== 'comic' && run.playable(page) && run.autoplays(page) && !run.busy())
                run.play(page, 'walk', true);
            },
            cancel() {
              if (walkGoal === target) walkGoal = null;
            },
          });
          return;
        }
      }
      walkGoal = null;
      ctx.media.settleFocus(startFocus);
    };
    loop((now) => {
      const geo = geometry(ctx);
      if (!geo) return false;
      const held = now - start >= TAP_MS;
      if (!held && sameWalkDir && ctx.motion.sliding && ctx.motion.owner === 'walk') {
        last = now;
        return true;
      }
      const delta = travel(holdSpeed(ctx.transport.scrollRate), now - last);
      last = now;
      if (!delta) return true;
      const curTop = ctx.motion.here().y;
      if (!held && capTop != null) {
        const room = d * (capTop - curTop);
        if (room <= 0.5) return true;
        walkGoal = null;
        boundary?.stop();
        boundary = null;
        ctx.motion.cruise(curTop + d * Math.min(delta, room), now, 'walk');
        return true;
      }
      const r = cruise({ c: curTop + geo.H / 2, d: delta, dir: d, lo: geo.lo, hi: geo.hi });
      if (r.type === 'scroll') {
        walkGoal = null;
        boundary?.stop();
        boundary = null;
        ctx.motion.cruise(r.to - geo.H / 2, now, 'walk');
        return true;
      }
      return held ? edge(now) : true;
    });
    return;
  }
  if (canPan) {
    tap = () => {
      const p = view.local(i);
      if (p && ctx.media.focus()?.i === i && performance.now() - start < 180)
        view.pan(i, d * Math.max(0, Math.min(60, l.span / 5) - d * (p.offset - l.offset)));
    };
    loop((now) => {
      if (ctx.media.focus()?.i !== i) {
        stop();
        return false;
      }
      const delta = travel(holdSpeed(ctx.transport.scrollRate), now - last);
      if (!delta) return true;
      last = now;
      if (view.pan(i, d * delta)) return true;
      holdLimit(true);
      return false;
    });
    return;
  }
  const moved = normal();
  if (!moved && view.single && axis === 'x') {
    hitEdge(view, i, axis, d, true);
    return;
  }
  if (!view.single || (moved && l?.axis === axis)) return;
  loop((now) => {
    if (axis === 'y' && bookEdge(d)) return edge(now);
    if (view.local(view.selected) || view.selected < 0) return false;
    if (now - start >= 230 && now - last >= 110 && view.display(view.selected) !== 'wait') {
      if (!flip(d, axis)) return false;
      last = now;
    }
    return true;
  });
}
export function install(c: Ctx): void {
  ctx = c;
  const reset = () => {
    walkGoal = null;
    stop();
    stopPan();
  };
  ctx.on('select', reset);
  mainEl.addEventListener('pointerdown', stop);
  ctx.on('transport', (field) => {
    if (field === 'single' || field === 'mode') reset();
  });
  window.addEventListener('keydown', (e) => {
    if (!ctx.started) return;
    if ((ctx.deck.on || ctx.doc.on) && !openDialog()) return;
    const target = e.target instanceof Element ? e.target : null;
    if (e.isComposing || isTyping(target)) return;
    if (e.ctrlKey || e.metaKey || openDialog()) return;
    if (e.key === 'Escape') {
      ctx.topBar.show(false);
      mainEl.focus();
      return;
    }
    if (e.altKey) return;
    if (!current || target?.closest('[popover]')) return;
    for (const h of ctx.keys) if (h.down?.(e)) return;
    const k = e.key.toLowerCase();
    const vertical = ['w', 'arrowup', 's', 'arrowdown'].includes(k);
    if (vertical || ['a', 'arrowleft', 'd', 'arrowright'].includes(k)) {
      e.preventDefault();
      if (!e.repeat) {
        stop();
        navigate(e, ['w', 'arrowup', 'a', 'arrowleft'].includes(k) ? -1 : 1, vertical ? 'y' : 'x');
      }
      return;
    }
    if (!['home', 'end', 'pageup', 'pagedown', 'delete'].includes(k)) return;
    e.preventDefault();
    if (e.repeat) return;
    stop();
    if (k === 'home') toStart();
    else if (k === 'end') toEnd();
    else if (k === 'delete') safe(actions.remove)();
    else screenStep(k === 'pageup' ? -1 : 1);
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === 'Shift' && hold?.shiftKey && !e.shiftKey) stop();
    if (e.code === hold?.code) {
      const action = tap;
      stop();
      action?.();
    }
    for (const h of ctx.keys) h.up?.(e);
  });
  window.addEventListener('blur', () => {
    reset();
    for (const h of ctx.keys) h.blur?.();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      flush();
      reset();
    }
  });
}
