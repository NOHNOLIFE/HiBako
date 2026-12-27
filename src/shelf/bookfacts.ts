import type { Book } from '../types/model.ts';
import { bookStats } from '../core/bookstats.ts';
import { fmt, t } from '../core/locale.ts';
import { hue } from '../core/match.ts';
import { kindIcon } from '../core/model.ts';
import { icon, make, setLabel } from '../ui/dom.ts';
import { KINDS, KIND_LABEL, marksOf, rateColor, rateText, ratingOf, tagsOf } from './criteria.ts';

function fact(name: string, value: string | number, label: string): HTMLSpanElement {
  const el = make('span', 'bk-fact');
  el.append(icon(name), String(value));
  setLabel(el, label);
  return el;
}
export function contentFacts(b: Book): HTMLSpanElement[] {
  const { visibleKinds: n } = bookStats(b),
    marks = marksOf(b),
    out = KINDS.filter((k) => n[k]).map((k) => fact(kindIcon(k), n[k]!, t(KIND_LABEL[k])));
  if (marks) out.push(fact('bookmark', marks, fmt('bmCount', { n: marks })));
  return out;
}
export function rateFact(b: Book): HTMLSpanElement | null {
  const r = ratingOf(b);
  if (r == null) return null;
  const el = fact('star', rateText(r), fmt('rateSet', { n: rateText(r) }));
  el.classList.add('bk-rate');
  el.style.setProperty('--rc', rateColor(r));
  return el;
}
export const tagChips = (b: Book, max = Infinity): HTMLSpanElement[] =>
  tagsOf(b)
    .slice(0, max)
    .map((x) => {
      const el = make('span', 'tag', x);
      el.style.setProperty('--h', String(hue(x)));
      return el;
    });
