import { make, icon } from './dom.ts';
import { backdropClose, dialogHeader, dropDialog, onClosed } from './dialog.ts';
import { setSpinText, spinner } from './spinner.ts';

export interface AlertAction {
  text: string;
  primary?: boolean;
  run?: () => boolean | void;
}
export interface AlertOptions {
  id: string;
  icon?: string;
  title: string;
  body: Node;
  actions: readonly AlertAction[];
  blocking?: boolean;
  closed?: () => void;
}
export interface AlertHandle {
  dialog: HTMLDialogElement;
  close(): void;
}

const open = new Map<string, AlertHandle>();

export function alertBox(o: AlertOptions): AlertHandle {
  open.get(o.id)?.close();
  const dialog = make('dialog', 'alert-box'),
    body = make('div', 'al-body'),
    row = make('div', 'cf-actions');
  let done = false;
  const close = (): void => {
    if (done) return;
    done = true;
    open.delete(o.id);
    dropDialog(dialog);
    o.closed?.();
  };
  dialog.id = o.id;
  dialog.setAttribute('role', o.blocking ? 'alertdialog' : 'dialog');
  dialog.setAttribute('aria-labelledby', o.id + 'Title');
  const head = dialogHeader({ id: o.id + 'Title', onClose: close });
  head.title.textContent = o.title;
  if (o.icon) head.head.prepend(icon(o.icon));
  if (o.blocking) head.close.remove();
  body.append(o.body);
  for (const a of o.actions) {
    const b = make('button', a.primary ? 'primary' : '', a.text);
    b.onclick = () => {
      if (a.run?.() !== false) close();
    };
    row.append(b);
  }
  dialog.append(head.head, body, row);
  document.body.append(dialog);
  if (o.blocking) {
    dialog.addEventListener('cancel', (e) => e.preventDefault());
    onClosed(dialog, () => {
      if (!done && dialog.isConnected) dialog.showModal();
    });
  } else {
    onClosed(dialog, close);
    backdropClose(dialog, close);
  }
  dialog.showModal();
  (row.querySelector<HTMLElement>('.primary') ?? row.querySelector('button'))?.focus({ preventScroll: true });
  const handle = { dialog, close };
  open.set(o.id, handle);
  return handle;
}

export function busyBox(id: string, text: string): { text(s: string): void; close(): void } {
  const dialog = make('dialog', 'busy-box'),
    spin = spinner({ text, delay: 0 });
  dialog.id = id;
  dialog.setAttribute('closedby', 'none');
  spin.id = id + 'Text';
  dialog.setAttribute('aria-labelledby', spin.id);
  dialog.append(spin);
  document.body.append(dialog);
  dialog.showModal();
  return { text: (s) => setSpinText(spin, s), close: () => dropDialog(dialog) };
}

export const plainBody = (text: string): HTMLElement => make('p', '', text);
