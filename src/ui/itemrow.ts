import { make, icon, safe, setLabel } from './dom.ts';
import { fileName, fullName, setName } from './names.ts';
import type { Named, NamePage } from './names.ts';
import type { LazyButton } from './tilekit.ts';
import type { RowView } from '../types/prefs.ts';

export interface RowText {
  name: Named;
  file?: NamePage;
  sub?: string;
  tag?: string;
}
type RowEl = HTMLElement & { _row?: string };

export function itemRow(el: HTMLElement, view: RowView, iconId: string): HTMLElement | null {
  el.classList.add('li', 'li-' + view);
  const name = make('span', 'li-name'),
    sub = make('small', 'li-sub');
  if (view === 'text') {
    el.append(icon(iconId), name, sub);
    return null;
  }
  const box = make('span', 'li-pic'),
    bk = make('span', 't-bk'),
    body = make('span', 'li-body');
  box.append(bk);
  body.append(name, sub);
  el.append(box, body);
  return bk;
}
export function itemButton(cls: string, name: string, label: string, action: () => unknown): HTMLButtonElement {
  const b: LazyButton = make('button', 't-btn ' + cls);
  setLabel(b, label);
  b.onclick = safe(action);
  b.mvIcon = name;
  return b;
}
export function rowText(el: RowEl, { name, file, sub = '', tag = '' }: RowText): void {
  const text = el.classList.contains('li-text'),
    small = text ? tag : sub,
    from = !text && file ? fileName(file) : null,
    key = [fullName(name), from?.textContent, small].join('\n');
  if (el._row === key) return;
  el._row = key;
  setName(el.querySelector('.li-name')!, name);
  from?.append('· ' + small);
  el.querySelector('.li-sub')!.replaceChildren(from ?? small);
}
