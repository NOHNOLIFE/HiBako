import { shownName, stem } from '../core/model.ts';
import type { PageNames } from '../core/model.ts';

export type NamePage = PageNames & { path?: string };

export function nameLine(name: string): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = 'name-line';
  el.textContent = name;
  return el;
}
export function fileName(page: NamePage): HTMLSpanElement {
  const full = shownName(page),
    n = nameLine(stem(full.slice(full.lastIndexOf('/') + 1)));
  n.dataset.tip = full;
  return n;
}
export function nameLines(name: string, lead: Node | null = null): HTMLSpanElement {
  const el = document.createElement('span'),
    text = document.createElement('span');
  el.className = 'name-lines';
  if (lead) text.append(lead);
  text.append(name);
  el.append(text);
  return el;
}
