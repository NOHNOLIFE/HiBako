export interface Anchor {
  media: number;
  ctx: number;
  rate: number;
}
export interface VideoFacts {
  time: number;
  rate: number;
  paused: boolean;
  seeking: boolean;
  ended: boolean;
  ready: boolean;
}
export interface AudioFacts {
  running: boolean;
  anchor: Anchor | null;
  now: number;
}
export type SyncAction = 'idle' | 'keep' | 'stop' | 'start';

export const DRIFT = 0.15;
export const advancing = (v: VideoFacts): boolean => !v.paused && !v.seeking && !v.ended && v.ready;
export const mediaAt = (a: Anchor, now: number): number => a.media + (now - a.ctx) * a.rate;
export function syncAction(v: VideoFacts, a: AudioFacts): SyncAction {
  if (!advancing(v)) return a.running ? 'stop' : 'idle';
  if (!a.running) return 'start';
  if (!a.anchor) return 'keep';
  if (a.anchor.rate !== v.rate) return 'start';
  return Math.abs(mediaAt(a.anchor, a.now) - v.time) > DRIFT ? 'start' : 'keep';
}

export function gate(): { next(): number; cancel(): void; live(token: number): boolean } {
  let n = 0;
  return {
    next: () => ++n,
    cancel: () => void ++n,
    live: (token) => token === n,
  };
}
