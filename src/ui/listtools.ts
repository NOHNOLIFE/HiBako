import type { Ctx } from '../types/ctx.ts';
import type { PaneTools } from '../types/panes.ts';
import { t } from '../core/locale.ts';
import { icon, iconButton, make, setLabel } from './dom.ts';
import { arrangeMenu } from './arrangemenu.ts';
import type { ArrangeHost } from './arrangemenu.ts';
import { morePop } from './hoverpop.ts';
import { hoverGate } from './hoverintent.ts';
import { slopOf } from '../core/press.ts';

export interface ListToolsOptions<T> {
  icon: string;
  picked(): T[];
  switcher(at: { root: HTMLElement; button: HTMLButtonElement; label: HTMLElement }): { refresh(): void };
  filter: { label: string; el: HTMLElement; on(): boolean; sync(): void };
  arrange: Omit<ArrangeHost<T>, 'picked' | 'hide'>;
}

function unfold(el: HTMLElement, button: HTMLButtonElement, keys: HTMLElement): void {
  let x = 0;
  const { classList } = el,
    gate = hoverGate(() => !keys.offsetWidth && classList.add('open', 'fresh'));
  button.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && gate.arm(button));
  button.addEventListener('pointerleave', gate.stop);
  for (const type of ['click', 'presshold'] as const)
    button.addEventListener(type, (e) => (e as PointerEvent).pointerType === 'touch' && classList.add('open'));
  el.addEventListener('pointermove', (e) => {
    if (!classList.contains('fresh')) x = e.clientX;
    else if (Math.abs(e.clientX - x) > slopOf(e.pointerType)) classList.remove('fresh');
    if (e.pointerType === 'mouse' && keys.offsetWidth) classList.add('open');
  });
  el.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && classList.remove('open', 'fresh'));
  el.addEventListener('click', (e) => e.target === el && classList.contains('fresh') && button.click());
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'mouse' && !el.contains(e.target as Node)) classList.remove('open');
    },
    true,
  );
}

export function listTools<T>(ctx: Ctx, o: ListToolsOptions<T>, split = false): PaneTools {
  const el = make('div', 'list-tools'),
    button = make('button', 'deck-list-btn'),
    label = make('span', 'deck-list-name'),
    count = make('small', 'count'),
    keys = make('div', 'list-keys'),
    chev = icon('chevron-down');
  button.type = 'button';
  button.dataset.id = 'fav';
  chev.classList.add('deck-list-chev');
  button.append(icon(o.icon), label, count, chev);
  const tool = (id: string, name: string): HTMLButtonElement => {
    const b = iconButton(name, '', () => {});
    b.dataset.id = id;
    return b;
  };
  const filterBtn = tool('filter', 'filter'),
    sortBtn = tool('sort', 'sort'),
    sorter = arrangeMenu<T>({ ...o.arrange, picked: o.picked, hide: () => sorting.hide() });
  el.append(button);
  const sorting = morePop(sortBtn, sorter.pop);
  if (!split) {
    keys.append(filterBtn, sortBtn);
    el.append(keys, sorter.pop, o.filter.el);
    morePop(filterBtn, o.filter.el, () => t(o.filter.label));
    unfold(el, button, keys);
  }
  const switcher = o.switcher({ root: el, button, label });
  let lang = '';
  return {
    el,
    keys,
    sort: { btn: sortBtn, pop: sorter.pop },
    filter: o.filter,
    sync(n) {
      count.textContent = n == null ? '' : String(n);
      if (lang !== ctx.lang) {
        lang = ctx.lang;
        setLabel(sortBtn, t('shelfSort'));
        setLabel(filterBtn, t(o.filter.label));
      }
      switcher.refresh();
      if (sorting.open()) sorter.sync();
      o.filter.sync();
      filterBtn.setAttribute('aria-pressed', String(o.filter.on()));
    },
  };
}
