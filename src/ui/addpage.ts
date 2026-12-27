import { extend } from '../core/lang.ts';
import { fmt } from '../core/locale.ts';
import { iconButton, make, say } from './dom.ts';
import { actionRows } from './bulkmenu.ts';
import type { ActionAt, BulkItem } from '../types/panes.ts';

extend({
  addDone: [
    'Added to “{s}”: {n}',
    '已添加 {n} 项到「{s}」',
    '「{s}」に {n} 件を追加しました',
    '「{s}」에 {n}개를 추가했습니다',
  ],
  addSome: [
    'Added to “{s}”: {n} ({m} already there)',
    '已添加 {n} 项到「{s}」，{m} 项已在其中',
    '「{s}」に {n} 件を追加しました（{m} 件は追加済み）',
    '「{s}」에 {n}개를 추가했습니다({m}개는 이미 있음)',
  ],
  addNone: ['Already in “{s}”', '已在「{s}」里', '「{s}」に追加済みです', '이미 「{s}」에 있습니다'],
});
export const added = (s: string, n: number, all = n): void =>
  say(fmt(!n ? 'addNone' : n < all ? 'addSome' : 'addDone', { n, m: all - n, s }));

export interface AddPage {
  title: string;
  fresh: string;
  to: BulkItem[];
  create(name: string): void;
}
export function addPage(at: ActionAt, { title, fresh, to, create }: AddPage): void {
  const { host } = at,
    head = make('div', 'bulk-head'),
    form = make('form', 'pp-name'),
    input = make('input');
  head.append(make('p', '', title));
  input.placeholder = fresh;
  input.setAttribute('aria-label', fresh);
  input.maxLength = 60;
  input.autocomplete = 'off';
  form.append(
    input,
    iconButton('plus', fresh, () => form.requestSubmit()),
  );
  form.onsubmit = (e) => {
    e.preventDefault();
    at.close();
    create(input.value.trim());
  };
  input.onkeydown = (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    at.close(true);
  };
  host.dataset.page = 'add';
  host.replaceChildren(head, form, ...actionRows([to], -1, at));
  host.tabIndex = -1;
  host.focus({ preventScroll: true });
}
