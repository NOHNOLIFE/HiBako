import type { Ctx } from '../types/ctx.ts';
import type { Book } from '../types/model.ts';
import type { MotionApi, MotionCancelReason, MotionToOptions, PageTarget, ViewTarget } from './types.ts';
import { glidePlan, slideStep, turnSpan, slideDone, approach, MAX_DT } from '../core/engine.ts';
import { targetInView } from '../core/selection.ts';
import { stop as stopFling } from '../ui/dragscroll.ts';

interface Slide {
  goal: PageTarget;
  end: boolean;
  y: number;
  focus: number | null;
  cue: boolean;
  cued: boolean;
  owner: string;
  done: (() => void) | null;
  cancel: ((why: MotionCancelReason) => void) | null;
}

const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)');
export function motion(ctx: Ctx): MotionApi {
  const { main } = ctx,
    view = ctx.view;
  let hop: 'slide' | 'snap' | null = null,
    spinner: HTMLElement | undefined;
  function clearHop() {
    hop = null;
    spinner?.remove();
    spinner = undefined;
    view.discardPrepared();
  }
  let pos = 0,
    seen: number | null = null,
    v = 0,
    t = 0,
    book: Book | null = null,
    writer: string | null = null,
    moves = 0,
    slide: Slide | null = null,
    frame = 0;
  const stirred = new Map<string, number>();
  const H = (): number => main.clientHeight;
  const clampTop = (y: number): number => Math.min(Math.max(0, view.max), Math.max(0, y));
  function sync(): void {
    const top = view.top;
    if (view.book !== book) {
      book = view.book;
      seen = null;
      if (slide) quit('book');
    }
    if (seen == null) {
      pos = top;
      seen = top;
      v = 0;
      return;
    }
    if (Math.abs(top - seen) <= 0.5) return;
    if (Math.abs(top - view.correctedTop) < 0.5) {
      pos += top - seen;
      seen = top;
      return;
    }
    pos = seen = top;
    v = 0;
    moves++;
    writer = null;
    if (slide) quit('user');
  }
  function put(y: number, owner: string, target?: ViewTarget): void {
    if (owner !== writer) {
      if (writer != null) moves++;
      writer = owner;
    }
    if (target) {
      view.commit(target);
      pos = seen = view.top;
    } else {
      pos = clampTop(y);
      view.top = pos;
      seen = view.top;
    }
    stirred.set(owner, performance.now());
  }
  const yOf = (s: Slide): number => (s.end ? view.max : view.resolve(s.goal).top);
  const fireCue = (s: Slide): void => {
    if (s.cued || !s.cue || s.focus == null) return;
    if (!view.panes[0].slots.has(s.focus)) return;
    s.cued = true;
    ctx.media.cue(s.focus);
  };
  function quit(why: MotionCancelReason | null = null): void {
    const s = slide;
    if (!s) return;
    slide = null;
    clearHop();
    cancelAnimationFrame(frame);
    frame = 0;
    view.goal = null;
    view.follow();
    if (why) {
      if (s.focus != null) ctx.media.land(-1);
      s.cancel?.(why);
    } else {
      if (s.focus != null) ctx.media.land(s.focus);
      fireCue(s);
      s.done?.();
    }
  }
  function tick(now: number): void {
    frame = 0;
    if (!slide) return;
    sync();
    if (!slide) return;
    const to = (slide.y = yOf(slide));
    if (hop) {
      const snap = hop === 'snap';
      const a = approach(to, Math.sign(to - pos), snap ? 0 : H());
      if (!view.prepare(a.y, to)) {
        if (!spinner && view.hooks.spin) {
          spinner = view.hooks.spin();
          spinner.style.position = 'fixed';
          main.append(spinner);
        }
        frame = requestAnimationFrame(tick);
        return;
      }
      hop = null;
      spinner?.remove();
      spinner = undefined;
      v = a.v;
      put(a.y, slide.owner, snap && slide.goal.x != null ? view.resolve(slide.goal, slide.focus) : undefined);
      view.paint();
      fireCue(slide);
      t = now;
      if (snap) return quit();
      frame = requestAnimationFrame(tick);
      return;
    }
    const r = slideStep(
      pos,
      v,
      to,
      (now - t) * (slide.owner === 'walk' ? 1.15 : 1),
      slide.owner === 'turn' ? turnSpan(H()) : 0,
    );
    t = now;
    v = r.v;
    if (!slideDone(r.y, r.v, to)) {
      put(r.y, slide.owner);
      if (Math.abs(pos - r.y) < 0.5) {
        frame = requestAnimationFrame(tick);
        return;
      }
    }
    put(to, slide.owner);
    v = 0;
    quit();
  }
  const M: MotionApi = {
    get goal() {
      return slide ? slide.y : null;
    },
    get owner() {
      return slide?.owner ?? null;
    },
    get sliding() {
      return !!slide;
    },
    here() {
      sync();
      return { y: pos, moves };
    },
    calm(owner, now = performance.now()) {
      let last = -Infinity;
      for (const [who, at] of stirred) if (who !== owner && at > last) last = at;
      return now - last;
    },
    cruise(y, now = performance.now(), owner = 'cruise') {
      sync();
      if (slide) quit('taken');
      const dt = now - t;
      v = dt > 0 && dt <= MAX_DT ? (clampTop(y) - pos) / dt : 0;
      t = now;
      put(y, owner);
    },
    to(
      target,
      {
        focus = null,
        cue = false,
        keepInView = false,
        far = true,
        instant = false,
        owner = 'to',
        done = null,
        cancel = null,
        now = performance.now(),
      }: MotionToOptions = {},
    ) {
      const starts = view.panes[0].starts;
      if (!view.book?.pages.length || starts.length !== view.book.pages.length + 1) return null;
      if (typeof target !== 'number' && view.folded?.hide[target.i]) {
        const own = view.book,
          page = own.pages[target.i];
        ctx.fold.guard(own, target.i, () => {
          if (ctx.current === own && own.pages[target.i] === page)
            M.to(target, { focus: target.i, cue, keepInView, owner, done, cancel });
        });
        return null;
      }
      const fresh = view.book !== book;
      sync();
      const h = H(),
        destination = view.resolve(target, focus);
      focus = destination.focus;
      const was = slide;
      if (
        keepInView &&
        !instant &&
        !fresh &&
        !view.single &&
        focus != null &&
        !view.folded?.hide[focus] &&
        !(destination.goal.x != null && view.local(focus))
      ) {
        const vBottom = pos + h,
          elTop = starts[focus],
          elBottom = starts[focus + 1],
          pointY =
            typeof target !== 'number' && target.f != null && elBottom - elTop > h
              ? elTop + target.f * (elBottom - elTop)
              : null;
        if (targetInView(elTop, elBottom, pos, vBottom, pointY)) {
          if (was) {
            clearHop();
            slide = null;
            was.cancel?.('taken');
          }
          stopFling();
          cancelAnimationFrame(frame);
          frame = 0;
          v = 0;
          view.goal = null;
          ctx.media.land(focus);
          if (cue) ctx.media.cue(focus);
          done?.();
          return view.top;
        }
      }
      const s: Slide = {
        goal: destination.goal,
        end: destination.end,
        y: destination.top,
        focus,
        cue,
        cued: false,
        owner,
        done,
        cancel,
      };
      if (was) {
        clearHop();
        slide = null;
        if (was.focus != null && focus == null) ctx.media.land(-1);
        was.cancel?.('taken');
      }
      stopFling();
      if (Math.abs(now - t) > MAX_DT) v = 0;
      const plan = glidePlan(Math.abs(s.y - pos), h, far);
      slide = s;
      view.goal = s.y;
      view.follow();
      if (focus != null) ctx.media.land(focus, s.y);
      if (plan === 'hop' && !instant && !fresh && !view.single && !document.hidden && view.activity != null) {
        cancelAnimationFrame(frame);
        hop = destination.goal.x != null || calm?.matches ? 'snap' : 'slide';
        tick(now);
        return s.y;
      }
      if (
        instant ||
        fresh ||
        view.activity == null ||
        plan === 'jump' ||
        view.single ||
        destination.goal.x != null ||
        calm?.matches ||
        document.hidden
      ) {
        put(s.y, owner, typeof target === 'number' && !view.single ? undefined : destination);
        s.y = seen ?? s.y;
        v = 0;
        t = now;
        if (document.hidden || plan === 'hop' || (s.cue && s.focus != null && !view.panes[0].slots.has(s.focus)))
          view.paint();
        quit();
        return s.y;
      }
      fireCue(s);
      if (owner === 'turn' && was?.owner === 'turn' && frame) return s.y;
      cancelAnimationFrame(frame);
      frame = 0;
      if (v === 0) t = now;
      if (v !== 0 && now > t) tick(now);
      else frame = requestAnimationFrame(tick);
      return s.y;
    },
    stop(owner) {
      if (slide && (owner === undefined || slide.owner === owner)) quit('stop');
    },
  };
  main.addEventListener('wheel', () => M.stop(), { passive: true });
  main.addEventListener('pointerdown', () => {
    if (hop) M.stop();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || !slide) return;
    put((slide.y = yOf(slide)), slide.owner);
    v = 0;
    view.paint();
    quit();
  });
  main.addEventListener(
    'scroll',
    () => {
      const top = view.previousTop;
      if (seen == null || top == null || Math.abs(top - seen) <= 0.5 || Math.abs(top - view.correctedTop) < 0.5) return;
      stirred.set('user', performance.now());
    },
    { passive: true },
  );
  ctx.on('select', () => sync());
  return M;
}
