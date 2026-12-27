import type { Book, DocBookmark } from '../types/model.ts';
import type { MarkTarget } from '../core/markcommands.ts';
import type { MarkBucket } from '../core/docmarks.ts';
import { markBuckets } from '../core/docmarks.ts';
import { markTarget } from '../core/markcommands.ts';
import { make } from '../ui/dom.ts';

interface Dot {
  button: HTMLButtonElement;
  bucket: MarkBucket;
  index: number;
  target: MarkTarget;
}

export function ticks(host: HTMLElement, cls: string) {
  let marks: readonly DocBookmark[] = [],
    dots = new Map<string, Dot>(),
    label: ((m: DocBookmark) => string) | undefined;
  function show(dot: Dot) {
    const { button, index } = dot,
      mark = marks[index];
    if (button.dataset.id !== mark.id) {
      button.dataset.id = mark.id;
      dot.target = markTarget(dot.target.book, mark);
    }
    if (button.dataset.at !== String(mark.at)) button.dataset.at = String(mark.at);
    button.setAttribute('aria-label', label!(mark));
  }
  function clear() {
    dots.clear();
    marks = [];
    label = undefined;
    host.replaceChildren();
  }
  function draw(
    book: Book,
    next: readonly DocBookmark[],
    width: number,
    layout: boolean,
    project: (at: number, i: number) => number,
    text: (mark: DocBookmark) => string,
  ) {
    label = text;
    const changed =
      layout ||
      next.length !== marks.length ||
      (next !== marks && next.some((m, i) => m.id !== marks[i].id || m.at !== marks[i].at));
    marks = next;
    if (!changed) {
      for (const dot of dots.values()) show(dot);
      return;
    }
    const keep = new Map<string, Dot>();
    for (const bucket of markBuckets(marks, width, project)) {
      const first = marks[bucket.from];
      let dot = dots.get(first.id);
      if (dot) {
        dots.delete(first.id);
        if (dot.index < bucket.from || dot.index >= bucket.end) dot.index = bucket.from;
        dot.bucket = bucket;
      } else {
        const button = make('button', cls);
        button.type = 'button';
        if (cls === 'dr-bm') button.tabIndex = -1;
        button.dataset.bucket = first.id;
        dot = { button, index: bucket.from, bucket, target: markTarget(book, first) };
        host.append(button);
      }
      dot.button.style.left = bucket.fraction * 100 + '%';
      show(dot);
      keep.set(first.id, dot);
    }
    for (const { button } of dots.values()) button.remove();
    dots = keep;
  }
  const at = (button: HTMLElement): DocBookmark | undefined => marks[dots.get(button.dataset.bucket!)?.index ?? -1];
  function near(clientX: number, gap: number): HTMLElement | undefined {
    const r = host.getBoundingClientRect(),
      off = (dot: Dot) => Math.abs(clientX - r.left - dot.bucket.fraction * r.width);
    let best: Dot | undefined;
    for (const dot of dots.values()) if (off(dot) <= (best ? off(best) : gap)) best = dot;
    return best?.button;
  }
  function take(button: HTMLElement) {
    const dot = dots.get(button.dataset.bucket!);
    if (!dot || dot.button !== button) return;
    const { target, bucket } = dot;
    if (bucket.end - bucket.from > 1) {
      dot.index = dot.index + 1 < bucket.end ? dot.index + 1 : bucket.from;
      show(dot);
    }
    return target;
  }
  return { draw, clear, take, at, near };
}
