import type { MediaKind } from '../types/model.ts';
import type { LoopMode, PlayMode } from '../types/prefs.ts';

export type RateKind = 'scroll' | 'play';
export interface RateSpec {
  min: number;
  max: number;
  presets: readonly number[];
}
export type ControlButtonId =
  'play' | 'prevBook' | 'nextBook' | 'scrollRate' | 'mode' | 'single' | 'loop' | 'autoplay' | 'pin';

export const MODES: readonly PlayMode[] = ['comic', 'mixed', 'media'];
export const modeOf = (v: unknown): PlayMode => (MODES.includes(v as PlayMode) ? (v as PlayMode) : 'mixed');
export const RATES: Record<RateKind, RateSpec> = {
  scroll: { min: 0.2, max: 4, presets: [0.5, 1, 1.5, 2, 3] },
  play: { min: 0.5, max: 3, presets: [0.8, 1, 1.2, 1.5, 2] },
};
export const RATE_STEP = 0.1;
export function rateOf(v: unknown, kind: RateKind): number {
  const r = RATES[kind],
    n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.min(r.max, Math.max(r.min, Math.round(n * 10) / 10));
}
export const stepRate = (v: unknown, d: number, kind: RateKind): number =>
  rateOf(rateOf(v, kind) + (d > 0 ? RATE_STEP : -RATE_STEP), kind);
export const rateText = (x: number): string => (Math.round(x * 10) / 10).toFixed(1);
export const rateLabel = (x: number): string => rateText(x) + '×';
export const BOOST = 3;
export function boosted(kind: 'scroll' | MediaKind, rate: number): number {
  if (kind === 'audio') return Math.max(2, rate);
  return kind === 'video' ? Math.min(6, rate * BOOST) : rate * BOOST;
}
export const LOOPS: readonly LoopMode[] = ['file', 'book', 'books'];
export const loopOf = (v: unknown): LoopMode => (LOOPS.includes(v as LoopMode) ? (v as LoopMode) : 'book');
export const autoplayOk = (mode: PlayMode): boolean => mode !== 'comic';
export function disabledControls({ mode }: { mode: PlayMode }): Set<ControlButtonId> {
  const off = new Set<ControlButtonId>();
  if (mode === 'media') off.add('scrollRate');
  return off;
}
