import { safe, say, make, icon } from '../ui/dom.ts';
import { t } from '../core/locale.ts';
import type { Why } from '../ui/form.ts';

export function bindAction(button: HTMLButtonElement, run: () => unknown, why?: Why) {
  let busy = false;
  function sync() {
    const reason = why?.();
    button.ariaBusy = String(busy);
    button.ariaDisabled = String(busy || !!reason);
    if (why) {
      if (reason) button.dataset.tip = reason;
      else delete button.dataset.tip;
    }
  }
  const act = safe(async () => {
    try {
      await run();
    } finally {
      busy = false;
      sync();
    }
  });
  button.onclick = () => {
    const reason = why?.();
    if (reason) return say(reason);
    if (busy) return;
    busy = true;
    sync();
    void act();
  };
  sync();
  return sync;
}

export function settingAction(
  cls: string,
  key: string,
  name: string | undefined,
  run: () => unknown,
  why?: Why | 'navigate',
) {
  const el = make('button', cls),
    label = make('span');
  if (name) el.append(icon(name));
  el.append(label);
  if (why === 'navigate') el.onclick = safe(run);
  const state = why === 'navigate' ? null : bindAction(el, run, why);
  function sync() {
    label.textContent = t(key);
    state?.();
  }
  sync();
  return { el, sync };
}
