import { make } from './dom.ts';

export interface PageHud {
  el: HTMLElement;
  text: HTMLElement;
  arc: SVGCircleElement;
  set(text: string, ratio: number): void;
  flash(): void;
}
const SHOW = 1400;
export function pageHud(el: HTMLElement, ids: { arc?: string; text?: string } = {}): PageHud {
  const NS = 'http://www.w3.org/2000/svg',
    svg = document.createElementNS(NS, 'svg'),
    circle = (cls: string): SVGCircleElement => {
      const c = document.createElementNS(NS, 'circle');
      for (const [k, v] of Object.entries({ class: cls, cx: '10', cy: '10', r: '8' })) c.setAttribute(k, v);
      return c;
    },
    track = circle('track'),
    arc = circle('fill'),
    text = make('span');
  svg.setAttribute('class', 'ring');
  svg.setAttribute('viewBox', '0 0 20 20');
  arc.setAttribute('pathLength', '100');
  if (ids.arc) arc.id = ids.arc;
  if (ids.text) text.id = ids.text;
  svg.append(track, arc);
  el.classList.add('mv-pagehud', 'surf');
  el.setAttribute('aria-hidden', 'true');
  el.append(svg, text);
  let timer = 0;
  return {
    el,
    text,
    arc,
    set(value, ratio) {
      text.textContent = value;
      arc.style.strokeDashoffset = String(100 - ratio * 100);
    },
    flash() {
      el.classList.add('show');
      clearTimeout(timer);
      timer = window.setTimeout(() => el.classList.remove('show'), SHOW);
    },
  };
}
