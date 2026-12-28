import type { DocView } from './types.ts';
import type { Movement } from '../core/progress.ts';
import { flushProgress, moved, onSample, pendingMove } from '../reader/progress.ts';
import { finishFile, touch } from '../reader/seen.ts';
import type { Book } from '../types/model.ts';

type Source = Extract<Movement, { kind: 'doc' }>['source'];
export function lastAt(book: Book, page: string): { at: number; r?: number } {
  const move = pendingMove(book, 'doc', page);
  return move?.kind === 'doc'
    ? { at: move.value, r: move.r }
    : (book.docPos?.find((e) => e.page === page) ?? { at: 0 });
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
    const text = doc.handle.passage?.(at),
      range = doc.scroller.scrollHeight - height,
      r = range - top <= 1 ? 1 : top < height ? 0 : Math.min(0.9999, Math.round((top / range) * 1e4) / 1e4);
    touch(book);
    if (r === 1 && (range <= 1 || source === 'scroll' || source === 'auto')) finishFile(book, page);
    moved(book, { kind: 'doc', page: page.name, source, value: Math.round(at * 1e4) / 1e4, text, r });
  }
  function sample() {
    if (!box || !doc.handle || box !== doc.scroller || box.scrollTop === top) return;
    if (box.clientHeight !== height || box.clientWidth !== width) return;
    record(automatic() ? 'auto' : 'scroll');
  }
  onSample(sample);
  return { corrected, record, sample, flush: flushProgress };
}
