import { step } from '../core/cycle.ts';
import { extend } from '../core/lang.ts';
import { fmt } from '../core/locale.ts';
import type { Why } from './form.ts';
import { hoverPop } from './hoverpop.ts';
import { make, icon, say, setLabel } from './dom.ts';

extend({
  cyOf: ['{k}: {m}', '{k}：{m}', '{k}：{m}', '{k}: {m}'],
});

export interface CycleState<T extends string = string> {
  value: T;
  icon: string;
}
export interface CycleOptions<T extends string = string> {
  id: string;
  states: readonly CycleState<T>[];
  get(): T;
  set(value: T): void;
  label(value: T): string;
  title(): string;
  why?: Why;
  cls?: string;
  popCls?: string;
  button?: HTMLButtonElement | null;
}
export interface CycleHandle {
  button: HTMLButtonElement;
  pop: HTMLDivElement;
  sync(): void;
  hide(): void;
}

export function cycle<T extends string>({
  id,
  states,
  get,
  set,
  label,
  title,
  why,
  cls = '',
  popCls = '',
  button = null,
}: CycleOptions<T>): CycleHandle {
  const values = states.map((s) => s.value),
    iconOf = new Map<T, string>(states.map((s) => [s.value, s.icon]));
  const pop = make('div', ('cycle-pop ' + popCls).trim());
  let btn: HTMLButtonElement;
  if (button) {
    button.classList.add('cycle-btn', ...cls.split(' ').filter(Boolean));
    button.replaceChildren();
    btn = button;
  } else btn = make('button', ('cycle-btn ' + cls).trim());
  btn.dataset.id = id;
  btn.setAttribute('aria-haspopup', 'true');
  btn.setAttribute('aria-expanded', 'false');
  btn.append(icon(states[0].icon));
  pop.dataset.for = id;
  pop.setAttribute('role', 'group');
  const items = states.map((s) => {
    const b = make('button', 'icon-btn cycle-item');
    b.dataset.id = id + '-' + s.value;
    b.dataset.value = s.value;
    b.append(icon(s.icon));
    b.addEventListener('click', () => {
      if (get() !== s.value) set(s.value);
      sync();
    });
    pop.append(b);
    return b;
  });
  const place = (): void => {
    if (btn.isConnected && !pop.isConnected) btn.after(pop);
  };
  btn.addEventListener('pointerenter', place);
  const h = hoverPop(btn, pop, () => sync(), title);
  pop.addEventListener('toggle', (e) => btn.setAttribute('aria-expanded', String(e.newState === 'open')));
  const turn = (d: 1 | -1): void => {
    const reason = why?.();
    if (reason) return say(reason);
    set(step(values, get(), d));
    sync();
  };
  btn.addEventListener('click', () => turn(1));
  function sync(): void {
    const v = get(),
      reason = why?.() || '',
      name = (value: T): string => fmt('cyOf', { k: title(), m: label(value) });
    const use = btn.querySelector('use'),
      href = '#i-' + (iconOf.get(v) ?? states[0].icon);
    if (use && use.getAttribute('href') !== href) use.setAttribute('href', href);
    setLabel(btn, name(v));
    if (reason) btn.dataset.tip = title() + ' · ' + reason;
    btn.setAttribute('aria-disabled', String(!!reason));
    btn.dataset.value = v;
    for (const b of items) {
      const val = b.dataset.value as T;
      setLabel(b, name(val));
      b.setAttribute('aria-pressed', String(val === v));
    }
    if (btn.disabled || reason) h.hide();
  }
  sync();
  return { button: btn, pop, sync, hide: h.hide };
}
