import type { Ctx } from '../types/ctx.ts';
import type { MediaHud, MediaState, VolumeIcon } from './types.ts';

import { extend } from '../core/lang.ts';
import { nudge } from '../core/model.ts';

extend({
  cbVolume: ['Volume', '音量', '音量', '볼륨'],
  cbMute: ['Mute', '静音', 'ミュート', '음소거'],
  cbUnmute: ['Unmute', '取消静音', 'ミュート解除', '음소거 해제'],
  cbGain: ['Gain', '增益', 'ゲイン', '증폭'],
});
export const GAIN = { min: 0.2, max: 2, presets: [0.5, 1, 1.5, 2] };
export function install(ctx: Ctx, S: MediaState): void {
  const { get, put } = ctx;
  const level = (v: unknown): number => {
    const n = Number(v);
    return Number.isFinite(n) && v !== null && v !== '' ? Math.min(1, Math.max(0, n)) : 1;
  };
  let saveTimer = 0;
  ctx.prefs.runtime('volume', 1).runtime('muted', false);
  S.volume = level(get('volume'));
  S.muted = !!get('muted');
  let loud = S.volume || 1;
  S.gain = 1;
  let ac: AudioContext | null = null;
  const boosts = new WeakMap<HTMLMediaElement, GainNode>();
  function sound(el: HTMLMediaElement): void {
    const v = S.volume * S.gain;
    el.volume = Math.min(1, v);
    el.muted = S.muted;
    let node = boosts.get(el);
    if (v > 1 && !node) {
      ac ??= new AudioContext({ latencyHint: 'playback' });
      node = ac.createGain();
      ac.createMediaElementSource(el).connect(node).connect(ac.destination);
      boosts.set(el, node);
    }
    if (!node) return;
    node.gain.value = Math.max(1, v);
    if (ac!.state === 'suspended') void ac!.resume();
  }
  function applyVolume() {
    for (const p of S.all()) sound(p.el);
    ctx.emit('media', 'volume');
  }
  function saveVolume() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      loud = S.volume || loud;
      put('volume', S.volume);
      put('muted', S.muted);
    }, 300);
  }
  function setVolume(v: unknown, hud: MediaHud | null = null): void {
    S.volume = level(v);
    if (S.volume > 0) S.muted = false;
    applyVolume();
    saveVolume();
    show(hud);
  }
  function setGain(v: number): void {
    S.gain = Math.min(GAIN.max, Math.max(GAIN.min, Math.round(v * 10) / 10));
    applyVolume();
  }
  function show(hud: MediaHud | null): void {
    const v = S.muted ? 0 : S.volume;
    hud?.show(volIcon(), Math.round(v * 100) + '%', v);
  }
  function stepVolume(d: number, hud: MediaHud | null = null): void {
    if (S.muted && d < 0) show(hud);
    else setVolume(nudge(S.volume, d), hud);
  }
  function setMuted(on: boolean): void {
    S.muted = !!on;
    if (!on && !S.volume) S.volume = loud;
    applyVolume();
    saveVolume();
  }
  const volIcon = (): VolumeIcon => (S.muted || !S.volume ? 'volume-x' : S.volume < 0.5 ? 'volume-low' : 'volume');
  window.addEventListener('pagehide', () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      put('volume', S.volume);
      put('muted', S.muted);
    }
  });
  Object.assign(S, { setVolume, stepVolume, setMuted, setGain, sound, volIcon });
}
