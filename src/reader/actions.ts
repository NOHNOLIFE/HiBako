import type { Ctx } from '../types/ctx.ts';
import type { Actions } from './types.ts';
import { lang } from '../core/locale.ts';
import { put } from '../core/prefs.ts';
import { shelf, safe } from '../ui/dom.ts';
import { step, view } from './session.ts';
import { toolsState } from './shell.ts';
import { copyFile } from './copyfile.ts';
import { fitWindow } from '../ui/winsize.ts';

const shelfEl = shelf as HTMLDialogElement;

let ctx: Ctx;
export const actions: Actions = {
  shelf: () => {
    if (shelfEl.open) return;
    shelfEl.show();
    ctx.drawShelf('open');
    ctx.route.sync();
  },
  help: () => void window.open('https://www.hibako.app/pwa/guide/?lang=' + lang, '_blank', 'noopener'),
  prev: () => step(-1),
  next: () => step(1),
  copyFile: () => copyFile(ctx),
  fit: (value?: boolean | 'auto') => {
    if (view.single) {
      view.multiImage = !view.multiImage;
      put('multiImage', view.multiImage);
    } else {
      view.fit = value ?? (view.fit === 'auto' ? true : view.fit ? false : 'auto');
      put('fit', view.fit);
    }
    view.layout();
    toolsState();
  },
  winSize: () => fitWindow(ctx),
  full: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()),
};
const TEXT_INPUT = /^(?:|text|search|url|email|tel|password|number)$/;
const editable = (el: Element | null | undefined): boolean =>
  !!el &&
  ((el instanceof HTMLElement && el.isContentEditable) ||
    el.localName === 'textarea' ||
    (el.localName === 'input' && TEXT_INPUT.test(el.getAttribute('type')?.toLowerCase() ?? '')));
export function install(c: Ctx): void {
  ctx = c;
  window.addEventListener(
    'contextmenu',
    (e) => {
      const target = e.target;
      const el = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
      if (!editable(el)) e.preventDefault();
    },
    true,
  );
  document.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    if (target.closest('[data-close]')) target.closest<HTMLDialogElement>('dialog')?.close();
    else {
      const action = target.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (action) safe(actions[action])();
    }
  });
}
