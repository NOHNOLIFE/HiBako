import { make, icon, setLabel } from './dom.ts';
import { t } from '../core/locale.ts';
import type { Key, KeyRow } from './keyrow.ts';

export type LabelSource = string | (() => string);
export interface ControlButton extends HTMLButtonElement {
  label?: LabelSource;
}
export interface ControlPart {
  button: HTMLButtonElement;
  pop: HTMLElement;
  hide(): void;
}
export interface CtlBarOptions {
  ids?: { bar?: string; info?: string };
  keys: KeyRow;
}
export const pressed = (b: Element, on: boolean): void => b.setAttribute('aria-pressed', String(!!on));
export const labelOf = (b: ControlButton): string =>
  typeof b.label === 'function' ? b.label() : b.label ? t(b.label) : '';

export function ctlBar({ ids = {}, keys }: CtlBarOptions) {
  const bar = make('div'),
    line = make('div', 'cb-line'),
    seek = make('div', 'cb-seek'),
    info = make('div', 'mv-filerow cb-info');
  if (ids.bar) bar.id = ids.bar;
  if (ids.info) info.id = ids.info;
  bar.setAttribute('role', 'toolbar');
  bar.hidden = true;
  line.append(seek, info);
  keys.el.classList.add('cb-keys');
  bar.append(line, keys.el);
  const btns: Record<string, ControlButton> = {};
  const parts: Record<string, ControlPart> = {};
  function btn(
    id: string,
    name: string,
    label: LabelSource,
    action: ((e: MouseEvent) => void) | null,
    cls = '',
  ): ControlButton {
    const b: ControlButton = make('button', 'cb-btn ' + cls);
    b.dataset.id = id;
    b.append(icon(name));
    b.label = label;
    if (action) b.addEventListener('click', action);
    btns[id] = b;
    return b;
  }
  function part(id: string, p: ControlPart): void {
    parts[id] = p;
    btns[id] = p.button;
  }
  function key(id: string, opts: { tier?: 1 | 2; ref?: string; before?: boolean } = {}): Key {
    const k: Key = { id, el: btns[id], pop: parts[id]?.pop, tier: opts.tier };
    keys.add(k, opts.ref, opts.before);
    return k;
  }
  function mount(main: ControlButton, ...nav: ControlButton[]): void {
    main.classList.add('cb-main');
    for (const b of nav) b.classList.add('cb-nav');
    line.prepend(main, ...nav);
  }
  function hidePops(): void {
    for (const p of Object.values(parts)) p.hide();
    keys.hide();
  }

  function texts(skip?: (b: ControlButton) => boolean): void {
    bar.setAttribute('aria-label', t('controlBar'));
    for (const b of Object.values(btns)) if (b.label && !skip?.(b)) setLabel(b, labelOf(b));
  }
  return { bar, line, seek, info, keys, btns, btn, part, key, mount, texts, hidePops };
}
