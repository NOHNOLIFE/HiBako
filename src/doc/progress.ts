import type { DocView } from './types.ts';
import type { Movement } from '../core/progress.ts';
import { flushProgress, moved, onSample, pendingPosition } from '../reader/progress.ts';
import { posOf } from '../core/docreader.ts';
import type { Book } from '../types/model.ts';

type Source = Extract<Movement, { kind: 'doc' }>['source'];
export function resumeAt(book: Book, page: string): number {
  const pending = pendingPosition(book, 'doc', page);
  return typeof pending === 'number' ? pending : (posOf(book, page) ?? 0);
}
export function progress(doc: DocView, automatic: () => boolean) {
  let box: HTMLElement | undefined,
    top = 0,
    height = 0,
    width = 0;
  function corrected() {
    box = doc.scroller;
    top = box.scrollTop;
    height = box.clientHeight;
    width = box.clientWidth;
  }
  function record(source: Source, at = doc.here()) {
    corrected();
    const { book, page } = doc;
    if (!doc.handle || !book || !page || !height || !Number.isFinite(at) || at < 0) return;
    const text = doc.handle.passage?.(at);
    moved(book, { kind: 'doc', page: page.name, source, value: Math.round(at * 1e4) / 1e4, text });
  }
  function sample() {
    if (!box || !doc.handle || box !== doc.scroller || box.scrollTop === top) return;
    if (box.clientHeight !== height || box.clientWidth !== width) return;
    record(automatic() ? 'auto' : 'scroll');
  }
  onSample(sample);
  return { corrected, record, sample, flush: flushProgress };
}
