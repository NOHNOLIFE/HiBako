import { extend } from '../core/lang.ts';
import { t } from '../core/locale.ts';
import { make } from './dom.ts';
import { onClosed, backdropClose } from './dialog.ts';
import type { ConfirmOptions } from './types.ts';

type Focusable = Element & HTMLOrSVGElement;
type Choice = 'ok' | 'alternate' | null;
interface ConfirmBox {
  dialog: HTMLDialogElement;
  text: HTMLParagraphElement;
  no: HTMLButtonElement;
  yes: HTMLButtonElement;
  alternate: HTMLButtonElement;
  done: ((choice: Choice) => void) | null;
  back: Focusable | null;
  finish: (v: Choice) => void;
}

extend({
  confirmOk: ['OK', '确定', 'OK', '확인'],
});
let box: ConfirmBox | null = null;
function build(): ConfirmBox {
  const dialog = make('dialog', 'confirm-box'),
    text = make('p', 'cf-text'),
    row = make('div', 'cf-actions'),
    no = make('button', 'cf-cancel'),
    alternate = make('button', 'cf-alt'),
    yes = make('button', 'cf-ok');
  dialog.id = 'confirmBox';
  dialog.setAttribute('role', 'alertdialog');
  text.id = 'confirmText';
  dialog.setAttribute('aria-describedby', text.id);
  row.append(no, yes);
  dialog.append(text, row);
  document.body.append(dialog);
  const b: ConfirmBox = {
    dialog,
    text,
    no,
    yes,
    alternate,
    done: null,
    back: null,
    finish(v) {
      const done = b.done,
        back = b.back;
      if (!done) return;
      b.done = b.back = null;
      if (dialog.open) dialog.close();
      if (back?.isConnected && back.checkVisibility?.() !== false && !dialog.contains(document.activeElement))
        back.focus({ preventScroll: true });
      done(v);
    },
  };
  yes.onclick = () => b.finish('ok');
  alternate.onclick = () => b.finish('alternate');
  const cancel = () => b.finish(null);
  no.onclick = cancel;
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    cancel();
  });
  onClosed(dialog, cancel);
  backdropClose(dialog, cancel);
  dialog.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key !== 'Enter' || e.isComposing || e.repeat) return;
    e.preventDefault();
    b.finish(e.target === no ? null : e.target === alternate ? 'alternate' : 'ok');
  });
  return b;
}
export async function confirm(message: string, options?: ConfirmOptions): Promise<boolean> {
  return (await confirmChoice(message, options)) === 'ok';
}

export function confirmChoice(
  message: string,
  { ok, danger = false, alternate }: ConfirmOptions & { alternate?: string } = {},
): Promise<Choice> {
  const b = (box ??= build());
  b.finish(null);
  const { dialog, text, no, yes } = b;
  return new Promise((resolve) => {
    b.done = resolve;
    b.back = document.activeElement as Focusable | null;
    text.textContent = String(message);
    no.textContent = t('cancel');
    if (alternate) {
      b.alternate.textContent = alternate;
      b.alternate.classList.toggle('danger', danger);
      yes.before(b.alternate);
    } else b.alternate.remove();
    yes.textContent = ok ?? t('confirmOk');
    yes.className = 'cf-ok ' + (danger ? 'danger' : 'primary');
    dialog.showModal();
    text.scrollTop = 0;
    (danger ? no : yes).focus();
  });
}
