import { make, setLabel } from './dom.ts';
import { dropdown } from './dropdown.ts';
import { hoverPop } from './hoverpop.ts';

export interface SliderSpec {
  min: number;
  max: number;
  step: number;
  get(): number;
  set(v: number): void;
  text(v: number): string;
}
export interface SliderPreset {
  value: number;
  text: string;
}
export interface SliderOptions {
  slider: SliderSpec;
  presets?: readonly SliderPreset[];
}
export interface SliderHandle {
  range: HTMLInputElement;
  value: HTMLElement;
  sync(label?: string): void;
}
export interface DialOptions extends SliderOptions {
  id: string;
  cls?: string;
  label(): string;
  title(): string;
  face(btn: HTMLButtonElement): void;
  click(): void;
  nudge(d: number): void;
  lead?: { el: HTMLElement; sync(): void };
}
export interface DialHandle {
  button: HTMLButtonElement;
  pop: HTMLDivElement;
  sync(): void;
  hide(): void;
}
export function slider({ slider: spec, presets }: SliderOptions): SliderHandle {
  const range = make('input', 'dial-range'),
    menu = presets && dropdown({ trigger: 'dial-value', pick: (v) => spec.set(Number(v)) }),
    value = menu?.el ?? make('output', 'dial-value');
  range.type = 'range';
  Object.assign(range, { min: spec.min, max: spec.max, step: spec.step });
  range.addEventListener('input', () => spec.set(Number(range.value)));
  const options = presets?.map((p) => ({ value: String(p.value), label: p.text }));
  function sync(label?: string) {
    const v = spec.get(),
      text = spec.text(v);
    if (label) range.setAttribute('aria-label', label);
    if (document.activeElement !== range) range.value = String(v);
    range.style.setProperty('--v', String((v - spec.min) / (spec.max - spec.min)));
    if (!menu) return void (value.textContent = text);
    const hit = presets!.find((p) => Math.abs(p.value - v) < 1e-6);
    menu.sync(options!, hit ? String(hit.value) : text);
    if (label) menu.label(label);
  }
  return { range, value, sync };
}
export function wheelOn(el: HTMLElement & { disabled?: boolean }, nudge: (d: number) => void): void {
  el.addEventListener(
    'wheel',
    (e) => {
      if (el.disabled || !e.deltaY) return;
      e.preventDefault();
      nudge(e.deltaY < 0 ? 1 : -1);
    },
    { passive: false },
  );
}

export function dial(opt: DialOptions): DialHandle {
  const btn = make('button', 'cb-btn cb-dial keep-pop ' + (opt.cls ?? ''));
  btn.dataset.id = opt.id;
  const pop = make('div', 'cb-pop dial-pop'),
    s = slider(opt);
  pop.dataset.for = opt.id;
  const line = make('div', 'dial-line');
  line.append(...(opt.lead ? [opt.lead.el] : []), s.range, s.value);
  pop.append(line);
  const hover = hoverPop(btn, pop, sync, opt.title);
  const hide = () => hover.hide();
  btn.addEventListener('click', () => opt.click());
  wheelOn(btn, opt.nudge);
  function sync() {
    opt.face(btn);
    const label = opt.label();
    setLabel(btn, label);
    s.sync(label);
    opt.lead?.sync();
    if (btn.disabled) hide();
  }
  return { button: btn, pop, sync, hide };
}
