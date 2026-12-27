import type { PageKind } from '../types/model.ts';

export const COPY_MAX_BYTES = 128 * 1024 ** 2,
  COPY_MAX_SOURCE_PIXELS = 150_000_000,
  COPY_MAX_PIXELS = 40_000_000,
  COPY_MAX_SIDE = 32767;

export type CopyBlock = 'cfNone' | 'cfMedia' | 'cfDoc' | 'cfClip';
export function copyBlock(from: { kind: PageKind | null | undefined; clipboard: boolean }): CopyBlock | null {
  if (!from.kind) return 'cfNone';
  if (from.kind === 'audio' || from.kind === 'video') return 'cfMedia';
  if (from.kind === 'doc') return 'cfDoc';
  return from.clipboard ? null : 'cfClip';
}

export function copyTooBig(bytes: number, w?: number, h?: number): 'cfBig' | null {
  if (bytes > COPY_MAX_BYTES) return 'cfBig';
  return w && h && w * h > COPY_MAX_SOURCE_PIXELS ? 'cfBig' : null;
}

export interface CopyScale {
  scale: number;
  w: number;
  h: number;
}
export function copyScale(w: number, h: number): CopyScale {
  if (!(w > 0 && h > 0)) return { scale: 1, w: 0, h: 0 };
  const scale = Math.min(1, COPY_MAX_SIDE / Math.max(w, h), Math.sqrt(COPY_MAX_PIXELS / (w * h)));
  if (scale === 1) return { scale, w, h };
  return { scale, w: Math.max(1, Math.floor(w * scale)), h: Math.max(1, Math.floor(h * scale)) };
}

export function copyFailKey(name: string | undefined): 'cfPerm' | 'cfGone' | 'cfDecode' | null {
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'cfPerm';
    case 'NotFoundError':
    case 'NotReadableError':
    case 'TimeoutError':
      return 'cfGone';
    case 'EncodingError':
    case 'InvalidStateError':
      return 'cfDecode';
    default:
      return null;
  }
}
