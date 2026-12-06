import type { LoopMode, PlayMode } from '../types/prefs.ts';

export type RateKind = 'scroll' | 'play';
export interface RateSpec {
  min: number;
  max: number;
  presets: readonly number[];
}
export type ControlButtonId =
  | 'play'
  | 'prevBook'
  | 'toStart'
  | 'toEnd'
  | 'nextBook'
  | 'scrollRate'
  | 'mode'
  | 'single'
  | 'loop'
  | 'autoplay'
  | 'pin';
export type ControlRowSide = 'left' | 'right';
export interface RowSize {
  BTN: number;
  ROUND: number;
  GAP: number;
  SPACE: number;
  CENTER: number;
}
export interface RowPlan {
  hidden: Set<ControlButtonId>;
  more: boolean;
}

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
export const ROW = {
  run: 'play' as const,
  left: ['prevBook', 'toStart', 'toEnd', 'nextBook'] as readonly ControlButtonId[],
  midLeft: ['scrollRate', 'mode'] as readonly ControlButtonId[],
  midRight: ['single', 'loop', 'autoplay'] as readonly ControlButtonId[],
  pin: 'pin' as const,
};
export const COLLAPSE: readonly ControlButtonId[] = [
  'toStart',
  'toEnd',
  'single',
  'loop',
  'autoplay',
  'scrollRate',
  'mode',
  'prevBook',
  'nextBook',
];
const LEFT = new Set<ControlButtonId>([...ROW.left, ...ROW.midLeft]);
export const sideOf = (id: ControlButtonId): ControlRowSide => (LEFT.has(id) ? 'left' : 'right');
export const ROW_SIZE: RowSize = { BTN: 36, ROUND: 40, GAP: 2, SPACE: 12, CENTER: 8 };
const span = (n: number, size: RowSize): number => (n ? n * size.BTN + (n - 1) * size.GAP : 0);
const need = (a: number, b: number, size: RowSize): number => span(a, size) + span(b, size) + (a && b ? size.SPACE : 0);
export function rowPlan(width: number, size: RowSize = ROW_SIZE): RowPlan {
  const half = (width - size.ROUND - 2 * size.CENTER) / 2,
    hidden = new Set<ControlButtonId>(),
    shown = (ids: readonly ControlButtonId[]): number => ids.filter((id) => !hidden.has(id)).length;
  for (;;) {
    const over: Record<ControlRowSide, boolean> = {
      left: need(shown(ROW.left), shown(ROW.midLeft), size) > half,
      right: need(shown(ROW.midRight), (hidden.size ? 1 : 0) + 1, size) > half,
    };
    const next = COLLAPSE.find((id) => !hidden.has(id) && over[sideOf(id)]);
    if (!next) break;
    hidden.add(next);
  }
  return { hidden, more: hidden.size > 0 };
}
export const LOOPS: readonly LoopMode[] = ['file', 'book', 'books'];
export const loopOf = (v: unknown): LoopMode => (LOOPS.includes(v as LoopMode) ? (v as LoopMode) : 'book');
export const autoplayOk = (mode: PlayMode): boolean => mode !== 'comic';
export function disabledControls({ mode }: { mode: PlayMode }): Set<ControlButtonId> {
  const off = new Set<ControlButtonId>();
  if (mode === 'media') off.add('scrollRate');
  return off;
}
