import {
  holdSpeed,
  scrollSpeed,
  slideStep,
  slideDone,
  turnClock,
  turnSpan,
  glidePlan,
  approach,
} from '../core/engine.ts';
import { MAX_DT } from '../core/engine.ts';
import { openDialog } from '../ui/dom.ts';
import { autoStep, dwellMs, evenStep } from '../core/docreader.ts';
import { holdLimit, holdTurn, limitCue } from '../ui/turncue.ts';
import type { TurnCue } from '../ui/turncue.ts';

export interface MotionHost {
  scroller(): HTMLElement;
  ready(): boolean;
  rate(): number;
  prepare(from: number, to: number): boolean;
  update(): void;
  next(): boolean;
  changed(on: boolean): void;
  cue(d: 1 | -1): TurnCue;
}
export interface Motion {
  readonly on: boolean;
  readonly goal: number | null;
  start(): void;
  stop(): void;
  yield(): void;
  press(down: boolean): void;
  hold(code: string, d: 1 | -1, turn?: boolean): void;
  release(code?: string): void;
  screen(d: 1 | -1): void;
  locate(to: () => number, done: () => void, instant?: boolean): void;
  halt(): void;
}

const QUIET = 250,
  NUDGE = 24;
const atEdge = (el: HTMLElement, d: 1 | -1): boolean =>
  d > 0 ? el.scrollTop >= el.scrollHeight - el.clientHeight - 1 : el.scrollTop <= 0;

function cruiser() {
  let period = 0,
    carry = 0,
    credit = 0,
    key = '',
    paced = 0,
    plan: ReturnType<typeof evenStep> = null;
  return (el: HTMLElement, d: 1 | -1, speed: number, dt: number): number => {
    if (!dt) return 0;
    period = !period ? dt : dt < period * 1.5 ? period + (dt - period) * 0.1 : period * 1.02;
    const dpr = devicePixelRatio,
      now = speed + '/' + dpr;
    if (now !== key || Math.abs(period / paced - 1) > 0.08) {
      key = now;
      paced = period;
      plan = evenStep((speed * dpr * period) / 1000, period);
    }
    let px: number;
    if (plan) {
      credit += Math.max(1, Math.round(Math.min(dt, MAX_DT) / period));
      const steps = Math.floor(credit / plan.every);
      credit -= steps * plan.every;
      px = steps * plan.px;
    } else ({ px, carry } = autoStep(carry, speed * dpr, dt));
    if (px) el.scrollTop = (Math.round(el.scrollTop * dpr) + d * px + 0.01) / dpr;
    return px / dpr;
  };
}

export function motion(host: MotionHost): Motion {
  let on = false,
    frame = 0,
    last = 0,
    quiet = 0,
    pressed = false,
    ended = 0,
    held: {
      code: string;
      d: 1 | -1;
      start: number;
      due: ReturnType<typeof turnClock> | null;
      moved: number;
      armed: boolean;
      turn?: ReturnType<typeof holdTurn>;
    } | null = null,
    left = 0,
    velocity = 0,
    fraction = 0,
    sliding = 0,
    then = 0,
    landing: { to: () => number; done: () => void; hop: boolean } | null = null;
  const cruise = cruiser();

  function locate(to: () => number, done: () => void, instant = false) {
    const el = host.scroller();
    const plan = glidePlan(Math.abs(to() - el.scrollTop), el.clientHeight);
    release();
    if (landing?.hop) halt();
    ended = 0;
    quiet = performance.now() + QUIET;
    if (instant || document.hidden || plan === 'jump' || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      halt();
      done();
      return;
    }
    landing = { to, done, hop: plan === 'hop' };
    sliding ||= requestAnimationFrame(slide);
  }

  function limit(el: HTMLElement, d: 1 | -1, held = false): void {
    const r = el.getBoundingClientRect();
    limitCue('y', d, !atEdge(el, d > 0 ? -1 : 1), r.left, r.right, 'hold:' + d, held);
  }
  function screen(d: 1 | -1): void {
    const el = host.scroller(),
      h = el.clientHeight;
    if (atEdge(el, d)) return limit(el, d);
    if (landing || left * d < 0) halt();
    const to = Math.max(0, Math.min(el.scrollHeight - h, el.scrollTop + fraction + left + d * turnSpan(h)));
    left = to - el.scrollTop - fraction;
    ended = 0;
    quiet = performance.now() + QUIET;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      halt();
      el.scrollTop = to;
    } else sliding ||= requestAnimationFrame(slide);
  }
  function slide(now: number): void {
    const el = host.scroller(),
      dt = then ? now - then : 16;
    then = now;
    quiet = now + QUIET;
    if (landing) {
      const to = landing.to();
      if (landing.hop) {
        const a = approach(to, Math.sign(to - el.scrollTop), el.clientHeight);
        if (!host.prepare(a.y, to)) {
          sliding = requestAnimationFrame(slide);
          return;
        }
        el.scrollTop = a.y;
        host.update();
        fraction = 0;
        velocity = a.v;
        landing.hop = false;
      }
      left = landing.to() - el.scrollTop - fraction;
    }
    const s = slideStep(0, velocity, left, dt, landing ? 0 : turnSpan(el.clientHeight));
    velocity = s.v;
    left -= s.y;
    fraction += s.y;
    const done = slideDone(0, velocity, left),
      px = Math.round(fraction),
      before = el.scrollTop;
    fraction -= px;
    el.scrollTop += px;
    if (done || (px && el.scrollTop === before)) {
      const finish = landing?.done;
      halt();
      finish?.();
    } else sliding = requestAnimationFrame(slide);
  }
  function halt(): void {
    cancelAnimationFrame(sliding);
    if (landing?.hop) host.update();
    landing = null;
    sliding = left = velocity = fraction = then = 0;
  }

  function tick(now: number): void {
    frame = requestAnimationFrame(tick);
    const dt = last ? now - last : 0,
      el = host.scroller();
    last = now;
    if (held && openDialog()) release();
    if (held) {
      if (held.due) {
        if (held.due(now)) screen(held.d);
        return;
      }
      held.moved += cruise(el, held.d, holdSpeed(host.rate()), dt);
      quiet = now + QUIET;
      ended = 0;
      const h = held;
      if (!host.ready() || !atEdge(el, h.d)) {
        h.turn?.stop();
        h.turn = undefined;
        h.armed = false;
      } else if (!h.armed) limit(el, h.d, true);
      else if (!(h.turn ??= holdTurn(() => host.cue(h.d))).tick(now)) {
        h.turn = undefined;
        release();
      }
      return;
    }
    if (!on || pressed || now < quiet || !host.ready()) return;
    const speed = scrollSpeed(host.rate());
    if (el.scrollTop >= el.scrollHeight - el.clientHeight - 1) {
      ended ||= now;
      if (now - ended < dwellMs(speed, el.clientHeight)) return;
      ended = 0;
      if (!host.next()) stop();
      return;
    }
    ended = 0;
    cruise(el, 1, speed, dt);
  }
  function run(): void {
    if (frame || (!on && !held)) return;
    last = 0;
    frame = requestAnimationFrame(tick);
  }
  function rest(): void {
    if (on || held) return;
    cancelAnimationFrame(frame);
    frame = 0;
  }
  function release(code?: string): void {
    if (!held || (code && held.code !== code)) return;
    if (code && !held.due && performance.now() - held.start < 180)
      host.scroller().scrollTop += held.d * Math.max(0, NUDGE - held.moved);
    held.turn?.stop();
    holdLimit(false);
    held = null;
    rest();
  }
  function stop(): void {
    if (!on) return;
    on = false;
    rest();
    host.changed(false);
  }
  return {
    get goal() {
      return landing?.to() ?? null;
    },
    get on() {
      return on;
    },
    start() {
      if (on) return;
      on = true;
      quiet = ended = 0;
      run();
      host.changed(true);
    },
    stop,
    yield() {
      quiet = performance.now() + QUIET;
      ended = 0;
    },
    press(down) {
      pressed = down;
      if (!down) quiet = performance.now() + QUIET;
    },
    hold(code, d, turn = false) {
      if (!host.ready() || held?.code === code) return;
      const start = performance.now();
      held = { code, d, start, due: turn ? turnClock(start) : null, moved: 0, armed: atEdge(host.scroller(), d) };
      if (turn) screen(d);
      else halt();
      run();
    },
    release,
    screen,
    locate,
    halt,
  };
}
