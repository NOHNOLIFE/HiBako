import { t } from '../core/locale.ts';
import type { HoldRing } from './types.ts';
import { raiseNotices, topNoticeHost } from './noticelayer.ts';
import { setTip } from './tooltip.ts';

type FadeElement = HTMLElement & { fadeTimer?: number; fadeTok?: number };

const all = <T extends HTMLElement = HTMLElement>(root: ParentNode, sel: string): NodeListOf<T> =>
  root.querySelectorAll<T>(sel);

export const $ = <T extends Element = HTMLElement>(id: string): T => document.getElementById(id) as unknown as T,
  main = $('reader'),
  shelf = $<HTMLDialogElement>('shelf');
export function localizeTree(root: ParentNode = document): void {
  for (const el of all(root, '[data-t]')) el.textContent = t(el.dataset.t!);
  for (const el of all(root, '[data-label]')) setLabel(el, t(el.dataset.label!));
  for (const el of all(root, '[data-title]')) setTip(el, t(el.dataset.title!));
  for (const el of all(root, '[data-aria]')) el.setAttribute('aria-label', t(el.dataset.aria!));
  for (const el of all<HTMLInputElement>(root, '[data-placeholder]')) {
    el.placeholder = t(el.dataset.placeholder!);
    el.setAttribute('aria-label', el.placeholder);
  }
}
export function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string | null,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (tag === 'button') (el as HTMLButtonElement).type = 'button';
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}
export function svg<K extends 'svg' | 'circle' | 'path'>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}
export function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
    use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  svg.setAttribute('class', 'i');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}
export function iconButton(
  name: string,
  label: string,
  action: (e: MouseEvent) => unknown,
  className = '',
): HTMLButtonElement {
  const el = make('button', 'icon-btn ' + className);
  setLabel(el, label);
  el.append(icon(name));
  el.onclick = safe(action);
  return el;
}
export const setIcon = (el: ParentNode, name: string): void =>
  el.querySelector('use')?.setAttribute('href', '#i-' + name);
export function setLabel(el: HTMLElement, text: string): void {
  if (el.dataset.tip !== text) el.dataset.tip = text;
  if (el.getAttribute('aria-label') !== text) el.setAttribute('aria-label', text);
}
export function pickCheck<T extends Element>(el: T): T {
  const check = icon('check');
  check.classList.add('pick-check');
  el.append(check);
  return el;
}
export const openDialog = (): HTMLDialogElement | null => document.querySelector<HTMLDialogElement>('dialog[open]');
export function holdRing(): HoldRing {
  const el = make('div', 'hold surf'),
    dial = make('span', 'hold-dial'),
    text = make('span', 'hold-text'),
    glyph = icon('bookmark');
  let timer = 0;
  dial.innerHTML =
    '<svg class="hold-ring" viewBox="0 0 40 40" aria-hidden="true"><circle class="track" cx="20" cy="20" r="17"/><circle class="fill" cx="20" cy="20" r="17" pathLength="100"/></svg>';
  dial.append(glyph);
  el.append(dial, text);
  el.hidden = true;
  el.setAttribute('aria-hidden', 'true');
  document.body.append(el);
  function set(name: string, label: string, done: boolean): void {
    clearTimeout(timer);
    el.hidden = true;
    void el.offsetWidth;
    if (!done) el.className = 'hold surf tone-' + (name === 'bm-section' ? 'virt' : 'mark');
    el.classList.toggle('done', done);
    glyph.firstElementChild?.setAttribute('href', '#i-' + name);
    text.textContent = label;
    el.hidden = false;
    if (done)
      timer = setTimeout(() => {
        el.hidden = true;
      }, 900);
  }
  return {
    show: (name, label) => set(name, label, false),
    done: (name, label) => set(name, label, true),
    hide() {
      clearTimeout(timer);
      el.hidden = true;
    },
  };
}
interface NoticeAction {
  label: string;
  tip: string;
  run(): void;
}
type Say = (text: string, ms?: number, act?: NoticeAction) => void;
function noticer(find: () => HTMLElement): Say {
  let el: HTMLElement | undefined, timer: number | undefined, out: number | undefined;
  return (text, ms = 3800, act) => {
    const box = (el ??= find());
    clearTimeout(timer);
    clearTimeout(out);
    box.classList.remove('out');
    box.textContent = text;
    if (!text) return;
    if (act) {
      const b = make('button', '', act.label);
      b.dataset.tip = act.tip;
      b.onmousedown = (e) => e.preventDefault();
      b.onclick = () => {
        box.textContent = '';
        act.run();
      };
      box.append(b);
    }
    raiseNotices();
    timer = setTimeout(() => {
      box.classList.add('out');
      out = setTimeout(() => {
        box.textContent = '';
        box.classList.remove('out');
      }, EXIT_MS);
    }, ms);
  };
}
export const say = noticer(() => $('notice'));
export const sayTop = noticer(() => {
  const el = make('p', 'notice surf');
  el.id = 'noticeTop';
  el.setAttribute('role', 'status');
  topNoticeHost().prepend(el);
  return el;
});
export const sayKey = (key: string, ms?: number): void => say(t(key), ms);
export function safe<A extends unknown[]>(fn: (...args: A) => unknown): (...args: A) => Promise<void> {
  return (...args: A) =>
    Promise.resolve()
      .then(async () => {
        await fn(...args);
      })
      .catch((e: unknown) => {
        if ((e as { name?: string } | null)?.name !== 'AbortError') {
          console.warn(e);
          sayKey('failed');
        }
      });
}
const EXIT_MS = 160;
export function afterMotion(el: Element, cap = 600): Promise<void> {
  const run = el.getAnimations();
  if (!run.length) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, cap);
    void Promise.allSettled(run.map((a) => a.finished)).then(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}
export function fade(el: FadeElement, show: boolean): void {
  if (show) {
    el.fadeTok = (el.fadeTok ?? 0) + 1;
    clearTimeout(el.fadeTimer);
    el.classList.remove('leaving', 'seated', 'peek');
    el.hidden = false;
    return;
  }
  if (el.hidden || el.classList.contains('leaving')) return;
  if (el.matches('.fx, .edge-bar')) {
    el.hidden = true;
    return;
  }
  const tok = (el.fadeTok = (el.fadeTok ?? 0) + 1);
  const done = (): void => {
    if (el.fadeTok !== tok) return;
    clearTimeout(el.fadeTimer);
    el.hidden = true;
    el.classList.remove('leaving');
  };
  el.classList.add('leaving');
  el.fadeTimer = setTimeout(done, 400);
  void afterMotion(el, 400).then(done);
}
export function leavePopover(el: HTMLElement): void {
  if (!el.matches(':popover-open') || el.classList.contains('leaving')) return;
  el.classList.add('leaving');
  void afterMotion(el, 400).then(() => {
    if (!el.classList.contains('leaving')) return;
    el.classList.remove('leaving');
    if (el.matches(':popover-open')) el.hidePopover();
  });
}
export const showing = (el: HTMLElement): boolean =>
  !el.hidden && !el.classList.contains('leaving') && !el.classList.contains('peek');
export const floating = (el: HTMLElement): boolean => showing(el) && !el.classList.contains('seated');
export async function copy(value: string): Promise<void> {
  await navigator.clipboard.writeText(value);
  sayKey('copied');
}
