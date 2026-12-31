import { make, main, safe } from './dom.ts';
import { layer } from './tilekit.ts';
import type { TileListEl } from './tilekit.ts';

export interface RenameOptions {
  value: string;
  placeholder: string;
  label: string;
  save(value: string): Promise<unknown>;
  home?: HTMLElement;
}
interface RenameState {
  input: HTMLInputElement;
  item: HTMLElement;
  initial: string;
  back: Element | null;
  home: HTMLElement;
  save(value: string): Promise<unknown>;
}

let cur: RenameState | null = null;
const later = new Set<() => void>();
const hotOf = (item: HTMLElement) => item.closest<TileListEl>('.tile-list')?.mvHot;

export const renaming = (box?: Element | null): boolean => !!cur && (!box || box.contains(cur.input));
export const afterRename = (fn: () => void): void => void later.add(fn);

export function rename(item: HTMLElement, o: RenameOptions): void {
  if (cur) finish(true);
  const input = make('input', 'bm-edit');
  input.type = 'text';
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.value = o.value;
  input.placeholder = o.placeholder;
  input.setAttribute('aria-label', o.label);
  layer(item).append(input);
  item.classList.add('editing');
  hotOf(item)?.set(item);
  cur = {
    input,
    item,
    initial: input.value,
    back: item.closest('.ov-scroll') ?? document.activeElement,
    home: o.home ?? main,
    save: o.save,
  };
  input.focus({ preventScroll: true });
  input.select();
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      finish(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      finish(false);
    }
  });
  input.addEventListener('keyup', (e) => e.stopPropagation());
  for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu'] as const)
    input.addEventListener(type, (e) => e.stopPropagation());
  input.addEventListener('blur', () => {
    if (cur?.input === input) finish(true);
  });
}
function finish(commit: boolean): void {
  const s = cur;
  if (!s) return;
  cur = null;
  const value = s.input.value;
  s.item.classList.remove('editing');
  const hot = hotOf(s.item);
  if (hot) {
    hot.set(null);
    hot.refresh();
  }
  const focused = s.input === document.activeElement;
  s.input.remove();
  if (focused)
    ((s.back?.isConnected && s.back !== document.body ? s.back : s.home) as HTMLElement).focus({ preventScroll: true });
  const done = (): void => {
    for (const fn of [...later]) {
      later.delete(fn);
      fn();
    }
  };
  if (commit && s.initial !== value) safe(s.save)(value).finally(done);
  else done();
}
