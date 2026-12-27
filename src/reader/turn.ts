import type { Ctx } from '../types/ctx.ts';
import type { Axis } from '../core/readingLayout.ts';
import { extend } from '../core/lang.ts';
import { t, title } from '../core/locale.ts';
import { icon } from '../ui/dom.ts';
import { isVirtual } from '../core/virtual.ts';
import { bookName } from '../ui/virtmark.ts';
import { bindCue, edgeCue, turnCue } from '../ui/turncue.ts';
import type { TurnCue } from '../ui/turncue.ts';
import { neighbor, step, view } from './session.ts';

extend({
  turnPrev: ['Previous', '向前翻', '前へ', '이전'],
  turnNext: ['Next', '向后翻', '次へ', '다음'],
  turnNoPrev: ['No previous book', '没有上一本', '前の本はありません', '이전 책 없음'],
  turnNoNext: ['No next book', '没有下一本', '次の本はありません', '다음 책 없음'],
  seekUnavailable: [
    'Media not ready to seek',
    '当前媒体暂时无法定位',
    'シークできません',
    '미디어를 탐색할 수 없습니다',
  ],
});

export function bookEdge(d: number, whole = false): boolean {
  if (!view.single) return d > 0 ? view.atEnd : view.atStart;
  const p = view.local(view.selected);
  return (
    view.selected >= 0 &&
    view.navigate(d, whole ? undefined : 'y') < 0 &&
    (p?.axis !== 'y' || (d > 0 ? p.offset >= p.max - 0.01 : p.offset <= 0.01))
  );
}

export function cue(ctx: Ctx, axis: Axis, d: number, book: boolean, onPage?: () => void): TurnCue {
  const owner = view.book;
  if (book) {
    const target = neighbor(d);
    return turnCue(
      d,
      target && {
        cover: (el) => ctx.pic.show(el, target),
        name: (el) => bookName(el, title(target), isVirtual(target)),
      },
      t(d > 0 ? 'turnNoNext' : 'turnNoPrev'),
      () => void step(d),
      () => owner === view.book && bookEdge(d, true) && neighbor(d) === target,
    );
  }
  const next = view.navigate(d),
    node = edgeCue(axis, d, 'page-turn');
  node.setAttribute('aria-label', t(d > 0 ? 'turnNext' : 'turnPrev'));
  node.append(icon('chevron-down'));
  return bindCue(
    node,
    d,
    true,
    () => onPage?.(),
    () => owner === view.book && next >= 0 && view.navigate(d) === next,
  );
}
