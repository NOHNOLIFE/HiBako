import { docLabel, pageKind, shownName, stem } from '../core/model.ts';
import type { PageNames } from '../core/model.ts';

export type NamePage = PageNames & { path?: string };
export type Named = string | NamePage;

export const fullName = (name: Named): string => (typeof name === 'string' ? name : shownName(name));
export function setName(el: Element, name: Named): void {
  el.replaceChildren(typeof name === 'string' ? name : fileName(name));
}
function nameLine(name: string): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = 'name-line';
  el.textContent = name;
  return el;
}
export function fileName(page: NamePage, text: (name: string) => HTMLElement = nameLine): HTMLSpanElement {
  const el = document.createElement('span'),
    ext = document.createElement('span');
  el.className = 'file-name';
  ext.className = 'mv-ext ' + pageKind(page);
  ext.textContent = docLabel(page);
  el.append(text(stem(shownName(page).split('/').pop()!)), ...(ext.textContent ? [ext] : []));
  return el;
}
export function nameLines(name: string, lead?: Node): HTMLSpanElement {
  const el = document.createElement('span'),
    text = document.createElement('span');
  el.className = 'name-lines';
  if (lead) text.append(lead);
  text.append(name);
  el.append(text);
  return el;
}
