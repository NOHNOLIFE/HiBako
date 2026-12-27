import type { Lang } from '../types/prefs.ts';
import { PASSAGES } from './passages.ts';
import type { Passage } from './passages.ts';

export const ESC_TAPS = 4;
export const ESC_WINDOW = 450;

export interface EscKeyLike {
  key: string;
  repeat?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
}

export interface EscTapper {
  feed(ev: EscKeyLike, now: number): boolean;
  reset(): void;
}

export function createEscTapper(opts: { taps?: number; windowMs?: number } = {}): EscTapper {
  const taps = opts.taps ?? ESC_TAPS,
    windowMs = opts.windowMs ?? ESC_WINDOW;
  let count = 0,
    last = 0;
  const reset = () => {
    count = 0;
    last = 0;
  };
  return {
    reset,
    feed(ev, now) {
      if (ev.isComposing || ev.repeat || ev.key !== 'Escape' || ev.ctrlKey || ev.altKey || ev.metaKey) {
        reset();
        return false;
      }
      if (count > 0 && now - last <= windowMs) count++;
      else count = 1;
      last = now;
      if (count >= taps) {
        reset();
        return true;
      }
      return false;
    },
  };
}

export function pickPassageIndex(
  count: number,
  seed: number,
  remote: boolean,
  peerShift: number,
  lastIndex = -1,
): number {
  if (count <= 1) return 0;
  const base = ((Math.trunc(seed) % count) + count) % count;
  if (!remote) return base === lastIndex ? (base + 1) % count : base;
  const span = count - 1,
    shift = 1 + (((Math.trunc(peerShift) % span) + span) % span);
  return (base + shift) % count;
}

export function passageFor(lang: Lang, index: number): Passage {
  const list = PASSAGES[lang] ?? PASSAGES.en,
    i = ((Math.trunc(index) % list.length) + list.length) % list.length;
  return list[i];
}
