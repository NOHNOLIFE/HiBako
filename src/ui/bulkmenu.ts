import { extend } from '../core/lang.ts';
import { fmt, t } from '../core/locale.ts';
import { icon, iconButton, make, safe, say, setIcon, setLabel } from './dom.ts';
import { morePop } from './hoverpop.ts';
import type { ActionAt, BulkGroups, BulkHandle, BulkItem } from '../types/panes.ts';

extend({
  picked: ['Selected', '已选中', '選択中', '선택됨'],
  bulkOf: ['Selected {n} / {m}', '已选 {n} / {m}', '選択 {n} / {m}', '선택 {n} / {m}'],
  bulk: ['Batch actions', '批量操作', '一括操作', '일괄 작업'],
  bulkEnter: [
    'Select multiple · or right-click / two-finger tap an item',
    '多选 · 也可右键或双指点某一项',
    '複数選択 · 項目の右クリックか 2 本指タップでも開始',
    '다중 선택 · 항목을 오른쪽 클릭하거나 두 손가락으로 탭해도 됩니다',
  ],
  bulkTop: ['To top', '置顶', '先頭へ', '맨 위로'],
  bulkBottom: ['To bottom', '置底', '末尾へ', '맨 아래로'],
  bulkExit: ['Exit multi-select', '退出多选', '複数選択を終了', '다중 선택 종료'],
  bulkSelectAll: ['Select all', '全选', 'すべて選択', '모두 선택'],
  bulkInvert: ['Invert selection', '反选', '選択を反転', '선택 반전'],
});

export interface BulkMenu {
  picked: number;
  total: number;
  invert(): void;
  exit(): void;
  groups: BulkGroups;
}

export const bulkPop = (btn: HTMLButtonElement, pop: HTMLElement): BulkHandle['h'] =>
  morePop(btn, pop, undefined, () => btn.classList.contains('picking'));
export function bulkButton(cls: string, popCls: string): BulkHandle {
  const btn = iconButton('bulk', '', () => {}, cls),
    badge = make('span', 'nbadge'),
    pop = make('div', 'menu-pop ' + popCls),
    acts = make('div', 'bulk-actions');
  btn.dataset.id = 'bulk';
  btn.append(badge);
  pop.append(acts);
  return { btn, badge, pop, acts, h: bulkPop(btn, pop) };
}

export function actionRows(groups: BulkGroups, all: number, at: ActionAt): HTMLElement[] {
  const out: HTMLElement[] = [];
  let rows: HTMLElement | null = null;
  function wire(el: HTMLButtonElement, item: BulkItem): HTMLButtonElement {
    el.dataset.bulk = item.id;
    if (item.pressed != null) el.setAttribute('aria-pressed', String(item.pressed));
    if (item.why) el.setAttribute('aria-disabled', 'true');
    el.onclick = safe(async () => {
      if (item.why) return say(item.why);
      if (!item.stay) at.close();
      await item.run(at);
    });
    return el;
  }
  const part = (item: BulkItem): string => (item.n && item.n !== all ? String(item.n) : '');
  function line(item: BulkItem): HTMLElement {
    const el = make('button', 'cm-item ' + (item.cls ?? '')),
      n = part(item);
    el.append(icon(item.icon), make('span', '', item.label));
    if (n) el.append(make('small', '', n));
    return wire(el, item);
  }
  function key(item: BulkItem): HTMLElement {
    const n = part(item),
      el = iconButton(item.icon, [item.label, n, item.why].filter(Boolean).join(' · '), () => {});
    if (n) el.append(make('span', 'nbadge', n));
    return wire(el, item);
  }
  for (const g of groups) {
    const row = 'items' in g ? g : null,
      items = 'items' in g ? g.items : g;
    if (!items.length) continue;
    if (!row || !rows) out.push(make('hr', 'bulk-sep'));
    if (!row) {
      rows = null;
      out.push(...items.map(line));
      continue;
    }
    if (!rows) out.push((rows = make('div', 'act-rows')));
    const keys = make('div', 'act-keys');
    keys.append(...items.map(key));
    rows.append(make('span', '', row.name), keys);
  }
  return out;
}

export function drawBulkMenu(menu: BulkMenu, at: ActionAt): void {
  const head = make('div', 'bulk-head picking');
  head.append(make('p', '', fmt('bulkOf', { n: menu.picked, m: menu.total })));
  const invert = iconButton('select-all', t('bulkSelectAll'), () => menu.invert(), 'bulk-invert');
  setIcon(invert, menu.picked ? 'select-invert' : 'select-all');
  setLabel(invert, t(menu.picked ? 'bulkInvert' : 'bulkSelectAll'));
  invert.disabled = !menu.total;
  const quit = iconButton('exit', t('bulkExit'), () => menu.exit(), 'bulk-exit');
  head.append(quit, invert);
  delete at.host.dataset.page;
  at.host.replaceChildren(head, ...actionRows(menu.groups, menu.picked, at));
}
