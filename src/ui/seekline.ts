import { make } from './dom.ts';

export interface SeekLine {
  bar: HTMLDivElement;
  fill: HTMLElement;
  knob: HTMLElement;
  marks: HTMLDivElement;
  paint(f: number): void;
}
export function seekLine(label: string): SeekLine {
  const bar = make('div', 'mv-bar'),
    track = make('div', 'mv-track'),
    fill = make('i', 'mv-fill'),
    knob = make('i', 'mv-knob'),
    marks = make('div', 'mv-marks');
  bar.dataset.nodrag = '';
  bar.setAttribute('role', 'slider');
  bar.setAttribute('aria-label', label);
  bar.setAttribute('aria-valuemin', '0');
  track.append(fill);
  bar.append(track, marks, knob);
  return {
    bar,
    fill,
    knob,
    marks,
    paint(f) {
      fill.style.transform = 'scaleX(' + f + ')';
      knob.style.left = f * 100 + '%';
    },
  };
}
