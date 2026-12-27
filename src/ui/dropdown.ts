import { make, icon, setLabel } from './dom.ts';
import { placePop } from './placepop.ts';

export interface DropdownOption {
  value: string;
  label: string;
}
export interface DropdownSpec {
  cls?: string;
  trigger?: string;
  pick(value: string): void;
}
export interface Dropdown {
  readonly el: HTMLElement;
  readonly button: HTMLButtonElement;
  sync(options: readonly DropdownOption[], value: string): void;
  label(text: string): void;
  hide(): void;
}

export function dropdown({ cls = '', trigger, pick }: DropdownSpec): Dropdown {
  const el = make('span', ('dropdown ' + cls).trim()),
    button = make('button', ('dropdown-btn ' + (trigger ?? '')).trim()),
    face = make('span', 'dropdown-face'),
    menu = make('div', 'menu-pop dropdown-menu');
  menu.popover = 'auto';
  menu.setAttribute('role', 'menu');
  button.popoverTargetElement = menu;
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  button.append(face);
  if (trigger === undefined) button.append(icon('chevron-down'));
  el.append(button, menu);
  const hide = (): void => {
    if (menu.matches(':popover-open')) menu.hidePopover();
  };
  menu.addEventListener('toggle', (e) => {
    const open = e.newState === 'open';
    button.setAttribute('aria-expanded', String(open));
    if (!open) {
      delete menu.dataset.placed;
      return;
    }
    menu.style.minWidth = button.offsetWidth + 'px';
    placePop(button, menu);
    menu.dataset.placed = '';
  });
  return {
    el,
    button,
    sync(options, value) {
      const chosen = options.find((o) => o.value === value);
      face.textContent = chosen?.label ?? value;
      button.dataset.value = value;
      while (menu.childElementCount > options.length) menu.lastElementChild!.remove();
      options.forEach((o, i) => {
        let item = menu.children.item(i);
        if (!item) {
          const b = make('button', 'dropdown-item');
          b.setAttribute('role', 'menuitemradio');
          b.append(make('span'), icon('check'));
          b.onclick = () => {
            hide();
            pick(b.dataset.value!);
          };
          menu.append(b);
          item = b;
        }
        item.setAttribute('data-value', o.value);
        item.setAttribute('aria-checked', String(o.value === value));
        if (item.firstElementChild!.textContent !== o.label) item.firstElementChild!.textContent = o.label;
      });
    },
    label: (text) => setLabel(button, text),
    hide,
  };
}
