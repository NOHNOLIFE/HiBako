import type { Anchor } from '../core/audiosync.ts';
import { gate, syncAction } from '../core/audiosync.ts';
import type { FallbackCodec } from '../core/audiofix.ts';
import { acRecord, firstStep, isFallbackCodec, NO_AUDIO, recordedCodec, sniffable } from '../core/audiofix.ts';

export interface FixEl extends EventTarget {
  currentTime: number;
  playbackRate: number;
  paused: boolean;
  seeking: boolean;
  ended: boolean;
  readyState: number;
  muted: boolean;
  webkitAudioDecodedByteCount?: number;
}
export interface FixPlayer {
  el: FixEl;
  kind: string;
  page: { ac?: string };
  res: { name: string; mime?: string } | null;
  stamp: string | null;
}
export interface FixEngine {
  start(): void;
  stop(): void;
  running(): boolean;
  anchor(): Anchor | null;
  clock(): number;
  gain(v: number): void;
  close(): void;
}
export interface EngineHooks {
  time(): number;
  rate(): number;
  fail(e: unknown): void;
}
export interface FixDeps<P extends FixPlayer = FixPlayer> {
  probe(p: P, signal: AbortSignal): Promise<string | null>;
  prepare(codec: FallbackCodec, signal: AbortSignal): Promise<unknown | null>;
  open(p: P, prepared: unknown, hooks: EngineHooks, signal: AbortSignal): Promise<FixEngine | null>;
  save(p: P): void;
  silent(p: P): void;
  gain(): number;
  muted(): boolean;
}

const SILENT = 4;
const EVENTS = [
  'play',
  'playing',
  'pause',
  'waiting',
  'seeking',
  'seeked',
  'ratechange',
  'ended',
  'emptied',
  'timeupdate',
  'volumechange',
];
interface State<P> {
  p: P;
  g: ReturnType<typeof gate>;
  ctl: AbortController;
  engine: FixEngine | null;
  quiet: boolean;
  stop: (() => void) | null;
}

export function createFix<P extends FixPlayer>(deps: FixDeps<P>) {
  const states = new WeakMap<P, State<P>>();
  const live = new Set<State<P>>();
  const failed = new WeakSet<object>();
  const gone = new WeakSet<object>();

  function release(p: P): void {
    const st = states.get(p);
    if (!st) return;
    states.delete(p);
    st.g.cancel();
    st.ctl.abort();
    drop(st);
  }
  function drop(st: State<P>): void {
    st.stop?.();
    st.stop = null;
    const e = st.engine;
    st.engine = null;
    live.delete(st);
    try {
      e?.close();
    } catch {}
    if (st.quiet) {
      st.quiet = false;
      st.p.el.muted = deps.muted();
    }
  }
  function giveUp(st: State<P>): void {
    gone.add(st.p.page);
    drop(st);
    listen(st);
  }
  function listen(st: State<P>): void {
    const { p } = st,
      { el } = p;
    let n = 0;
    const on = (): void => {
      const mute = el.webkitAudioDecodedByteCount === 0;
      if (mute && (el.paused || el.readyState < 3 || ++n < SILENT)) return;
      st.stop?.();
      st.stop = null;
      if (mute) deps.silent(p);
    };
    el.addEventListener('timeupdate', on);
    st.stop = () => el.removeEventListener('timeupdate', on);
  }
  function sync(st: State<P>): void {
    const { p, engine } = st,
      el = p.el;
    if (!engine) return;
    if (st.quiet && (el.webkitAudioDecodedByteCount ?? 0) > 0) return giveUp(st);
    const act = syncAction(
      {
        time: el.currentTime,
        rate: el.playbackRate,
        paused: el.paused,
        seeking: el.seeking,
        ended: el.ended,
        ready: el.readyState >= 3,
      },
      { running: engine.running(), anchor: engine.anchor(), now: engine.clock() },
    );
    if (act === 'stop') engine.stop();
    else if (act === 'start') {
      if (!st.quiet) {
        st.quiet = true;
        el.muted = true;
      }
      engine.gain(deps.gain());
      engine.start();
    }
  }
  function attach(st: State<P>): void {
    const el = st.p.el,
      on = (e: Event): void => {
        if (e.type === 'volumechange') {
          if (st.quiet && !el.muted) el.muted = true;
          return;
        }
        sync(st);
      };
    for (const type of EVENTS) el.addEventListener(type, on);
    st.stop = () => {
      for (const type of EVENTS) el.removeEventListener(type, on);
    };
  }
  async function run(st: State<P>, token: number): Promise<void> {
    const { p } = st,
      signal = st.ctl.signal,
      alive = (): boolean => st.g.live(token);
    let codec = recordedCodec(p.page.ac, p.stamp);
    if (firstStep(codec) === 'probe') {
      if (failed.has(p.page)) return;
      codec = await deps.probe(p, signal);
      if (!alive()) return;
      if (codec === null) return void failed.add(p.page);
      if (p.stamp) {
        p.page.ac = acRecord(p.stamp, codec);
        deps.save(p);
      }
    }
    if (codec === NO_AUDIO) return;
    if (!isFallbackCodec(codec) || gone.has(p.page)) return listen(st);
    const prepared = await deps.prepare(codec, signal);
    if (!alive()) return;
    if (prepared === null) return listen(st);
    const engine = await deps.open(
      p,
      prepared,
      {
        time: () => p.el.currentTime,
        rate: () => p.el.playbackRate,
        fail: () => {
          if (alive()) giveUp(st);
        },
      },
      signal,
    );
    if (!alive()) return engine?.close();
    if (!engine) return listen(st);
    st.engine = engine;
    live.add(st);
    attach(st);
    sync(st);
  }
  return {
    meta(p: P): void {
      release(p);
      if (p.kind !== 'video' || !p.res || !sniffable(p.res.name, p.res.mime)) return;
      const st: State<P> = { p, g: gate(), ctl: new AbortController(), engine: null, quiet: false, stop: null };
      states.set(p, st);
      run(st, st.g.next()).catch(() => {
        if (states.get(p) === st) giveUp(st);
      });
    },
    release,
    volume(): void {
      const v = deps.gain();
      for (const st of live) st.engine?.gain(v);
    },
  };
}
