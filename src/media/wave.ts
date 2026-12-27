export interface CaptureMediaElement extends HTMLMediaElement {
  captureStream?(): MediaStream;
  mozCaptureStream?(): MediaStream;
}
export interface WavePlayer {
  el: CaptureMediaElement;
  node: HTMLElement;
  card: HTMLElement | null;
}
interface AudioTap {
  read(out: number[]): boolean;
  close(): void;
}
export interface WaveController {
  kick(): void;
  seen(v: boolean): void;
}
type AudioContextSinkOptions = AudioContextOptions & { sinkId?: { type: 'none' } };

const BEAT = 0.55,
  BINS = 64,
  PITCH = 7,
  RISE = 70,
  FALL = 300,
  QUIET = 1500;
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const shown = new Set<WaveController>();
const owner = new WeakMap<Element, WaveController>();
let audio: AudioContext | null = null;
const io = new IntersectionObserver((es) => {
  for (const e of es) owner.get(e.target)?.seen(e.isIntersecting);
});
const again = (): void => {
  for (const w of [...shown]) w.kick();
};
reduce.addEventListener?.('change', again);
document.addEventListener('visibilitychange', again);

function later(fn: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(fn, { timeout: 500 });
    return () => window.cancelIdleCallback(id);
  }
  const id = setTimeout(fn, 50);
  return () => clearTimeout(id);
}

function create(): AudioContext | null {
  const opts: readonly (AudioContextSinkOptions | undefined)[] = [{ sinkId: { type: 'none' } }, undefined];
  for (const o of opts)
    try {
      return (audio ??= new AudioContext(o));
    } catch {}
  return null;
}

const canTap = (el: CaptureMediaElement): boolean => !!(el.captureStream ?? el.mozCaptureStream);
function ensureAudio(done: (ok: boolean) => void): () => void {
  if (audio) {
    done(true);
    return () => {};
  }
  return later(() => done(!!create()));
}

function tapMedia(el: CaptureMediaElement): AudioTap | null {
  const ctx = audio;
  if (!ctx) return null;
  let stream: MediaStream | null = null;
  try {
    stream = (el.captureStream ?? el.mozCaptureStream)?.call(el) ?? null;
    if (!stream) return null;
    const s = stream;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const an = ctx.createAnalyser();
    an.fftSize = 2048;
    an.smoothingTimeConstant = 0.6;
    an.minDecibels = -90;
    an.maxDecibels = -20;
    const data = new Uint8Array(an.frequencyBinCount),
      bin = ctx.sampleRate / an.fftSize;
    let node: MediaStreamAudioSourceNode | null = null;
    const attach = (): void => {
      if (node || !s.getAudioTracks().length) return;
      try {
        node = ctx.createMediaStreamSource(s);
        node.connect(an);
      } catch {
        node = null;
      }
    };
    attach();
    s.addEventListener('addtrack', attach);
    let edges: number[] | null = null;
    return {
      read(out: number[]): boolean {
        if (!node || ctx.state !== 'running') return false;
        an.getByteFrequencyData(data);
        const n = out.length;
        if (edges?.length !== n + 1) {
          edges = [];
          for (let k = 0; k <= n; k++) edges.push(Math.min(data.length - 2, (60 * (14000 / 60) ** (k / n)) / bin));
        }
        let loud = 0;
        for (let k = 0; k < n; k++) {
          const mid = (edges[k] + edges[k + 1]) / 2,
            i = Math.floor(mid);
          let m = data[i] + (data[i + 1] - data[i]) * (mid - i);
          for (let j = Math.ceil(edges[k]); j < edges[k + 1]; j++) m = Math.max(m, data[j]);
          loud = Math.max(loud, m);
          out[k] = (m / 255) ** 1.4;
        }
        return loud > 8;
      },
      close(): void {
        s.removeEventListener('addtrack', attach);
        try {
          node?.disconnect();
        } catch {}
        for (const t of s.getTracks()) t.stop();
      },
    };
  } catch {
    for (const t of stream?.getTracks() ?? []) t.stop();
    return null;
  }
}

function noise(): (out: number[], now: number, dt: number) => void {
  let env = 0.5,
    envTo = 0.6,
    envAt = 0,
    tilt: number[] = [],
    tiltTo: number[] = [],
    tiltAt = 0,
    to: number[] = [],
    at: number[] = [];
  return (out, now, dt) => {
    const n = out.length;
    if (tilt.length !== n) {
      tilt = Array.from({ length: n }, () => 0.5 + Math.random() * 0.5);
      tiltTo = tilt.slice();
      to = Array(n).fill(0);
      at = Array(n).fill(0);
    }
    if (now >= envAt) {
      envTo = Math.random() < 0.25 ? 0.85 + Math.random() * 0.15 : 0.2 + Math.random() * 0.65;
      envAt = now + 90 + Math.random() * 650;
    }
    env += (envTo - env) * Math.min(1, dt / 140);
    if (now >= tiltAt) {
      const peaks = 1 + Math.floor(Math.random() * 3),
        centres = Array.from({ length: peaks }, () => Math.random());
      for (let i = 0; i < n; i++) {
        const x = i / Math.max(1, n - 1),
          near = Math.max(...centres.map((c) => 1 - Math.min(1, Math.abs(x - c) * 2.2)));
        tiltTo[i] = 0.35 + 0.65 * near * (0.6 + Math.random() * 0.4);
      }
      tiltAt = now + 1200 + Math.random() * 2600;
    }
    for (let i = 0; i < n; i++) {
      tilt[i] += (tiltTo[i] - tilt[i]) * Math.min(1, dt / 900);
      if (now >= at[i]) {
        to[i] = Math.min(1, env * tilt[i] * (0.3 + Math.random() * 0.95));
        at[i] = now + 50 + Math.random() * 280;
      }
      out[i] += (to[i] - out[i]) * Math.min(1, dt / (to[i] > out[i] ? 50 : 170));
    }
  };
}

export interface Hearing {
  readonly bars: number[];
  readonly lit: number;
  step(now: number, dt: number): boolean;
  close(): void;
}
export function hearing(media: () => CaptureMediaElement, quiet = false, bins = BINS): Hearing {
  const levels = Array<number>(bins).fill(0),
    peaks = levels.slice(),
    bars = levels.slice();
  let source: AudioTap | null | undefined = undefined,
    random: ((out: number[], now: number, dt: number) => void) | null = null,
    pending: (() => void) | null = null,
    loudAt = -Infinity,
    floor = 0,
    peak = 0,
    lit = 0;
  function open(): void {
    const el = media();
    if (audio) source = tapMedia(el);
    else if (!canTap(el)) source = null;
    else
      pending ??= ensureAudio((ok) => {
        pending = null;
        if (!ok) source = null;
      });
  }
  function beat(out: number[], dt: number): void {
    const loud = out.reduce((a, b) => a + b, 0) / out.length;
    peak = Math.max(loud, peak - dt * 0.00004);
    floor = Math.min(loud, floor + dt * 0.00008);
    const v = (loud - floor) / Math.max(0.1, peak - floor),
      to = v < BEAT ? 0.5 * (v / BEAT) ** 1.5 : 1;
    lit += (to - lit) * (1 - Math.exp(-dt / (to > lit ? 35 : 200)));
  }
  function shape(dt: number): void {
    for (let i = 0; i < bins; i++) peaks[i] = Math.max(levels[i], peaks[i] - dt * 0.0001, 0.12);
    const at = (i: number): number => levels[i] / peaks[i];
    for (let i = 0; i < bins; i++) {
      const near = (at(Math.max(0, i - 1)) + 2 * at(i) + at(Math.min(bins - 1, i + 1))) / 4,
        v = Math.max(0, (near - 0.25) / 0.75) ** 1.3;
      bars[i] += (v - bars[i]) * (1 - Math.exp(-dt / (v > bars[i] ? RISE : FALL)));
    }
  }
  return {
    bars,
    get lit() {
      return lit;
    },
    step(now, dt) {
      if (source === undefined) open();
      let live = false,
        heard = levels;
      if (source) {
        const got = levels.slice();
        if (source.read(got)) loudAt = now;
        if (quiet || now - loudAt < QUIET) {
          live = true;
          heard = got;
          for (let i = 0; i < bins; i++) levels[i] = Math.max(got[i], levels[i] - dt * 0.0016);
        }
      }
      if (!live) (random ??= noise())(levels, now, dt);
      beat(heard, dt);
      shape(dt);
      return live;
    },
    close() {
      pending?.();
      pending = null;
      source?.close();
      source = undefined;
      loudAt = -Infinity;
    },
  };
}

export function wave(p: WavePlayer, bars: HTMLElement, glow: HTMLElement, ratio: () => number): WaveController {
  const canvas = document.createElement('canvas'),
    g = canvas.getContext('2d')!,
    heard = hearing(() => p.el);
  bars.append(canvas);
  let on = false,
    visible = false,
    frame = 0,
    last = 0,
    watched: HTMLElement | null = null;
  const mo = new MutationObserver(() => kick());
  const setMode = (m: 'live' | 'random' | 'still'): void => {
    if (bars.dataset.wave !== m) bars.dataset.wave = m;
  };
  function paint(): void {
    const w = bars.clientWidth,
      h = bars.clientHeight,
      d = Math.min(devicePixelRatio || 1, 2),
      mid = h / 2;
    if (!w) return;
    if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
      canvas.width = Math.round(w * d);
      canvas.height = Math.round(h * d);
    }
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, h);
    g.beginPath();
    const n = Math.max(16, Math.min(BINS, Math.round(w / PITCH))),
      step = w / n,
      bar = Math.min(5, step * 0.55);
    for (let i = 0; i < n; i++) {
      const tall = Math.max(bar, Math.max(...heard.bars.slice((i * BINS) / n, Math.ceil(((i + 1) * BINS) / n))) * h);
      g.roundRect((i + 0.5) * step - bar / 2, mid - tall / 2, bar, tall, bar / 2);
    }
    const ink = g.createLinearGradient(0, 0, w, 0),
      f = ratio(),
      { color, borderTopColor: rest } = getComputedStyle(bars);
    ink.addColorStop(0, color);
    ink.addColorStop(f, color);
    ink.addColorStop(f, rest);
    ink.addColorStop(1, rest);
    g.fillStyle = ink;
    g.fill();
  }
  function tick(now: number): void {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(100, last ? now - last : 16);
    last = now;
    setMode(heard.step(now, dt) ? 'live' : 'random');
    glow.style.opacity = String(heard.lit);
    if (!p.node.classList.contains('mv-cued')) paint();
  }
  function start(): void {
    if (frame) return;
    last = 0;
    frame = requestAnimationFrame(tick);
  }
  function stop(): void {
    if (!frame) return;
    cancelAnimationFrame(frame);
    frame = 0;
    heard.close();
    glow.style.opacity = '';
  }
  function kick(): void {
    if (p.node !== watched) {
      mo.disconnect();
      watched = p.node;
      mo.observe(watched, { attributes: true, attributeFilter: ['class'] });
    }
    const c = p.node.classList,
      show = c.contains('playing') && !c.contains('mv-out') && bars.isConnected && !!p.card?.contains(bars);
    if (show !== on) {
      on = show;
      if (on) {
        shown.add(api);
        io.observe(bars);
      } else {
        shown.delete(api);
        io.unobserve(bars);
        visible = false;
      }
    }
    if (on && visible && !reduce.matches && document.visibilityState !== 'hidden') return start();
    stop();
    setMode('still');
  }
  const api: WaveController = {
    kick,
    seen(v: boolean) {
      visible = v;
      kick();
    },
  };
  owner.set(bars, api);
  return api;
}
