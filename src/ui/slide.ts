import { START, END, velocity, glide, launch, reach, stack, resample, steady } from '../core/fling.ts';
import type { PointerSample } from '../core/fling.ts';

export interface Track {
  el: Element;
  key?: unknown;
  by(d: number): number;
  live?(): boolean;
  land?(d: number): number;
}
export interface Tracks {
  x?: Track | null;
  y?: Track | null;
}
export interface Hold {
  add(e: PointerEvent): void;
  end(e: PointerEvent): void;
  drop(): void;
}
interface Flight {
  lanes: Lane[];
  t: number;
}
interface Lane {
  track: Track;
  v: number;
  owed: number;
  left: number | null;
}

const CHAIN = 500,
  AXES = ['x', 'y'] as const;
export const sampleOf = (e: PointerEvent): PointerSample => ({ t: e.timeStamp, x: e.clientX, y: e.clientY });
export function record(samples: PointerSample[], e: PointerEvent): void {
  const raw = e.getCoalescedEvents?.() ?? [];
  for (const s of (raw.length ? raw : [e]).map(sampleOf)) {
    const last = samples.at(-1)!;
    if (s.t > last.t) samples.push(s);
    else if (s.t === last.t) samples[samples.length - 1] = s;
  }
  if (samples.length > 512) samples.splice(0, 256);
}

export function slider() {
  let flight: Flight | null = null,
    caught: Flight | null = null,
    frame = 0;
  function stop(): void {
    cancelAnimationFrame(frame);
    flight = null;
  }
  function run(lanes: Lane[], t: number): void {
    stop();
    const f = (flight = { lanes, t });
    const tick = (time: number): void => {
      if (flight !== f) return;
      const dt = Math.max(0, time - f.t);
      f.t = time;
      for (const l of lanes) {
        const { track } = l;
        if (!(track.live?.() ?? (track.el.isConnected && track.el.clientHeight > 0))) {
          l.v = l.owed = 0;
          continue;
        }
        const owed = Math.abs(l.owed) < 1 ? l.owed : l.owed * 0.4,
          step = glide(l.v, dt),
          v = Math.abs(step.v) < END ? 0 : step.v;
        let { d } = step;
        l.owed -= owed;
        if (l.left != null) {
          if (!v) d = l.left;
          l.left -= d;
        }
        const got = d || owed ? track.by(d + owed) - owed : 0;
        l.v = Math.abs(d) >= 1 && !got ? 0 : v;
      }
      if (lanes.some((l) => l.v || l.owed)) frame = requestAnimationFrame(tick);
      else flight = null;
    };
    frame = requestAnimationFrame(tick);
  }

  function hold(start: PointerSample, tracks: Tracks): Hold {
    const samples = [start],
      at = { x: start.x, y: start.y },
      calm = { x: steady(null, start.x, start.t), y: steady(null, start.y, start.t) };
    let pending = 0;
    const step = (time: number): void => {
      pending = 0;
      const p = resample(samples, time),
        last = samples.at(-1)!;
      for (const a of AXES) calm[a] = steady(calm[a], p[a], time);
      const done = AXES.every((a) => p[a] === last[a] && Math.abs(calm[a].v - last[a]) < 0.5);
      for (const a of AXES) {
        const to = done ? last[a] : calm[a].v;
        tracks[a]?.by(at[a] - to);
        at[a] = to;
      }
      if (!done) pending = requestAnimationFrame(step);
    };
    const add = (e: PointerEvent): void => {
      record(samples, e);
      pending ||= requestAnimationFrame(step);
    };
    const drop = (): void => {
      cancelAnimationFrame(pending);
      pending = 0;
    };
    return {
      add,
      end(e) {
        add(e);
        const now = e.timeStamp,
          v = velocity(samples, now),
          last = samples.at(-1)!,
          prev = caught && now - caught.t <= CHAIN ? caught.lanes : [],
          id = (t: Track): unknown => t.key ?? t.el,
          lanes: Lane[] = [];
        caught = null;
        for (const a of AXES) {
          const track = tracks[a];
          if (!track) continue;
          const was = prev.find((l) => id(l.track) === id(track));
          lanes.push({ track, v: stack(was?.v ?? 0, -v[a]), owed: 0, left: null });
        }
        if (Math.hypot(...lanes.map((l) => l.v)) < START && !lanes.some((l) => l.track.land)) return;
        for (const l of lanes) {
          const a = l.track === tracks.x ? 'x' : 'y';
          l.owed = at[a] - last[a];
          if (!l.track.land) continue;
          l.left = l.track.land(reach(l.v) + l.owed) - l.owed;
          l.v = launch(l.left);
        }
        drop();
        run(lanes, now);
      },
      drop,
    };
  }
  return {
    hold,
    stop,
    go: (track: Track, d: number): void => run([{ track, v: launch(d), owed: 0, left: d }], performance.now()),
    catch(t: number): Element[] {
      const lanes = flight?.lanes ?? [];
      caught = flight && { lanes, t };
      stop();
      return Math.hypot(...lanes.map((l) => l.v)) < START ? [] : lanes.map((l) => l.track.el);
    },
    get moving(): boolean {
      return !!flight;
    },
  };
}
