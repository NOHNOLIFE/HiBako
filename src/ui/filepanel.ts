import type { Page } from '../types/model.ts';
import { docLabel, pageKind } from '../core/model.ts';
import { icon, make } from './dom.ts';
import { fileName } from './names.ts';

export const HOT = '.mv-cover,.mv-head,.mv-go,.mv-bar';

export function panelHead(page: Page): HTMLDivElement {
  const head = make('div', 'mv-head');
  head.append(fileName(page), make('span', 'mv-ext ' + pageKind(page), docLabel(page)));
  return head;
}
export function panelFoot(glyphs: readonly string[], bar: HTMLElement, value: HTMLElement): HTMLDivElement {
  const foot = make('div', 'mv-foot'),
    go = make('span', 'mv-go');
  go.setAttribute('role', 'button');
  go.append(...glyphs.map((name) => icon(name)));
  foot.append(go, bar, value);
  return foot;
}
export function filePanel(
  page: Page,
  art: HTMLElement,
  glyphs: readonly string[],
  bar: HTMLElement,
  value: HTMLElement,
) {
  const card = make('div', 'mv-card'),
    glass = make('div', 'mv-glass'),
    cover = make('div', 'mv-cover'),
    mask = make('span', 'mv-mask'),
    foot = panelFoot(glyphs, bar, value);
  cover.setAttribute('role', 'button');
  mask.append(...glyphs.map((name) => icon(name)));
  cover.append(art, mask);
  card.append(glass, cover, panelHead(page), foot);
  return { card, glass, cover, foot };
}
