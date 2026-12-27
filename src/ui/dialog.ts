import { t } from '../core/locale.ts';
import { make, icon, iconButton, setLabel, localizeTree, afterMotion } from './dom.ts';

export interface DialogHeaderOptions {
  id?: string;
  onClose: (e: MouseEvent) => unknown;
}
export interface DialogHeader {
  head: HTMLElement;
  title: HTMLHeadingElement;
  close: HTMLButtonElement;
  sync(text: string): void;
}
export interface ModalOptions {
  id: string;
  titleId: string;
  titleKey?: string | null;
  className?: string;
  html?: string;
}

export function onClosed(dialog: HTMLDialogElement, fn: () => void): void {
  dialog.addEventListener('close', () => {
    if (!dialog.open) fn();
  });
}

export function dropDialog(dialog: HTMLDialogElement): void {
  if (dialog.open) dialog.close();
  for (const el of [dialog, ...dialog.querySelectorAll('[id]')]) if (!el.closest('[popover]')) el.removeAttribute('id');
  void afterMotion(dialog).then(() => {
    if (!dialog.open) dialog.remove();
  });
}

export function backdropClose(dialog: HTMLDialogElement, close: () => void = () => dialog.close()): void {
  const outside = (e: MouseEvent): boolean => {
    const r = dialog.getBoundingClientRect();
    return (
      e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
    );
  };
  let armed = false;
  dialog.addEventListener('pointerdown', (e) => (armed = outside(e)));
  dialog.addEventListener('click', (e) => {
    const hit = armed && outside(e);
    armed = false;
    if (hit) close();
  });
}

export function dialogHeader({ id, onClose }: DialogHeaderOptions): DialogHeader {
  const head = make('header'),
    title = make('h2'),
    close = iconButton('close', '', onClose);
  if (id) title.id = id;
  head.append(title, close);
  return {
    head,
    title,
    close,
    sync(text) {
      title.textContent = text;
      setLabel(close, t('close'));
    },
  };
}

export function detailDialog(titleId: string, className: string, art: HTMLElement) {
  const dialog = make('dialog', 'detail ' + className),
    { head, title, sync } = dialogHeader({ id: titleId, onClose: () => dialog.close() }),
    body = make('div', 'dt-body scroll-grid'),
    list = make('dl');
  dialog.setAttribute('aria-labelledby', titleId);
  body.append(art, list);
  dialog.append(head, body);
  document.body.append(dialog);
  backdropClose(dialog);
  return { dialog, title, list, sync };
}
export function detailLine(
  name: string,
  value: HTMLElement | string,
  keys: readonly HTMLElement[] = [],
): HTMLElement[] {
  const dd = make('dd');
  if (keys.length) {
    const box = make('span', 'dt-keys');
    box.append(...keys);
    dd.append(box);
  }
  dd.prepend(value);
  return [make('dt', '', name), dd];
}

export function modal({ id, titleId, titleKey = null, className = '', html = '' }: ModalOptions): HTMLDialogElement {
  const dialog = make('dialog', className),
    head = make('header'),
    title = make('h2'),
    close = make('button', 'icon-btn');
  dialog.id = id;
  dialog.setAttribute('aria-labelledby', titleId);
  title.id = titleId;
  if (titleKey) title.dataset.t = titleKey;
  close.dataset.close = '';
  close.dataset.label = 'close';
  close.append(icon('close'));
  head.append(title, close);
  dialog.append(head);
  dialog.insertAdjacentHTML('beforeend', html);
  localizeTree(dialog);
  document.body.append(dialog);
  return dialog;
}
