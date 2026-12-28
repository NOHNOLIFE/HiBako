import type { Page, ReadingAnchor } from '../types/model.ts';
import { readingAnchor } from './readingPositions.ts';
import { clipOf } from './timeline.ts';

export type Position = ReadingAnchor | number | null;
export type Movement =
  | { kind: 'reader'; page: ''; source: 'scroll' | 'jump'; value: ReadingAnchor | null }
  | {
      kind: 'doc';
      page: string;
      source: 'open' | 'jump' | 'seek' | 'scroll' | 'auto';
      value: number;
      text?: string;
      r?: number;
    }
  | { kind: 'media'; page: string; source: 'play' | 'seek' | 'ended'; value: number | null };
export type Action = Movement & { seq: number; base: Position; prior?: Position };
export type Decision = 'write' | 'unchanged' | 'discard';

export function same(a: Position, b: Position): boolean {
  return (
    a === b ||
    (!!a &&
      !!b &&
      typeof a === 'object' &&
      typeof b === 'object' &&
      a.name === b.name &&
      a.f === b.f &&
      a.x === b.x &&
      a.end === b.end)
  );
}
export function decide(action: Action, stored: Position): Decision {
  if (same(stored, action.value)) return 'unchanged';
  return same(stored, action.base) || (action.prior !== undefined && same(stored, action.prior)) ? 'write' : 'discard';
}
export function record(move: Movement, seq: number, base: Position, sent?: Action): Action {
  return { ...move, seq, base, ...(sent && same(sent.base, base) && { prior: sent.value }) };
}
export function settle(current: Action, sent: Action, accepted: boolean): Action | undefined {
  if (current.seq === sent.seq) return;
  if (current.prior === undefined) return current;
  const { prior, ...next } = current;
  return { ...next, base: accepted ? prior : next.base };
}

const seconds = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
export function validAction(v: unknown): v is Action {
  if (!v || typeof v !== 'object') return false;
  const { kind, page, source, seq, base, prior, value } = v as Partial<Action>;
  if (!Number.isSafeInteger(seq) || !seq || seq < 1 || typeof source !== 'string') return false;
  const positions = prior === undefined ? [base, value] : [base, prior, value];
  if (kind === 'reader')
    return (
      page === '' && ['scroll', 'jump'].includes(source) && positions.every((p) => p === null || !!readingAnchor(p))
    );
  if (!page || typeof page !== 'string' || !positions.every((p) => p === null || seconds(p))) return false;
  if (kind === 'doc')
    return (
      seconds(value) &&
      ['open', 'jump', 'seek', 'scroll', 'auto'].includes(source) &&
      ['undefined', 'string'].includes(typeof (v as { text?: unknown }).text) &&
      ['undefined', 'number'].includes(typeof (v as { r?: unknown }).r)
    );
  return kind === 'media' && ['play', 'seek', 'ended'].includes(source) && (source !== 'ended' || value === null);
}

export function mediaPosition(page: Page, duration: number | null, t: number): number | null | undefined {
  if (!Number.isFinite(t)) return;
  const clip = clipOf(page, duration),
    end = clip && Number.isFinite(clip.b) ? clip.b : duration;
  return t > (clip?.a ?? 0) + 0.5 && !(end && end - t < 5) ? Math.round(t * 1000) / 1000 : null;
}
