import { make, icon, setIcon, setLabel, say } from './dom.ts';
import { slider as makeSlider } from './dial.ts';
import type { SliderPreset, SliderSpec } from './dial.ts';
import { dropdown } from './dropdown.ts';
import type { Dropdown, DropdownOption } from './dropdown.ts';

export type Text = string | (() => string);
export type Why = () => string | null | undefined;
export interface Row {
  el: HTMLElement;
  sync(): void;
}

const text = (v: Text): string => (typeof v === 'function' ? v() : v);

function paintWhy(el: HTMLElement, why: Why | undefined): string | null {
  const reason = why?.() || null;
  el.setAttribute('aria-disabled', String(!!reason));
  if (reason) el.dataset.tip = reason;
  else delete el.dataset.tip;
  return reason;
}
const guard = (why: Why | undefined, run: () => void) => (): void => {
  const reason = why?.();
  if (reason) say(reason);
  else run();
};
export function moreTip(): HTMLButtonElement {
  const b = make('button', 'icon-btn f-more');
  b.append(icon('info'));
  b.addEventListener('click', (e) => e.stopPropagation());
  return b;
}
interface Lead {
  label: Text;
  icon?: string;
  more?: Text;
}
function lead(o: Lead): { box: HTMLSpanElement; paint(): void } {
  const box = make('span', 'f-label'),
    name = make('span', 'f-name'),
    more = o.more ? moreTip() : null;
  if (o.icon) box.append(icon(o.icon));
  box.append(name);
  if (more) box.append(more);
  return {
    box,
    paint() {
      const s = text(o.label);
      if (name.textContent !== s) name.textContent = s;
      if (more) setLabel(more, text(o.more!));
    },
  };
}

export interface SegOption<T> {
  value: T;
  label: Text;
  icon?: string;
}
export interface SegOptions<T> extends Lead {
  options: readonly SegOption<T>[];
  get(): T;
  set(v: T): void;
  why?: Why;
}
export function seg<T>(o: SegOptions<T>): Row {
  const el = make('div', 'f f-row f-seg'),
    name = lead(o),
    group = segments(o);
  el.append(name.box, group.el);
  return {
    el,
    sync() {
      name.paint();
      group.el.setAttribute('aria-label', text(o.label));
      group.sync();
      paintWhy(el, o.why);
    },
  };
}

export function segments<T>(o: Omit<SegOptions<T>, keyof Lead>): Row {
  const el = make('div', 'f-segs');
  el.setAttribute('role', 'group');
  const items = o.options.map((x) => {
    const b = make('button', 'f-seg-btn');
    b.dataset.value = String(x.value);
    if (x.icon) b.append(icon(x.icon));
    b.addEventListener(
      'click',
      guard(o.why, () => {
        if (o.get() !== x.value) o.set(x.value);
        sync();
      }),
    );
    el.append(b);
    return { b, x };
  });
  function sync() {
    const v = o.get();
    for (const { b, x } of items) {
      const s = text(x.label);
      if (x.icon) setLabel(b, s);
      else if (b.textContent !== s) b.textContent = s;
      b.setAttribute('aria-pressed', String(x.value === v));
    }
  }
  return { el, sync };
}

export interface ToggleOptions extends Lead {
  get(): boolean;
  set(on: boolean): void;
  why?: Why;
}
export function toggle(o: ToggleOptions): Row {
  const el = make('div', 'f f-row f-toggle'),
    name = lead(o),
    sw = make('span', 'f-sw');
  el.append(name.box, sw);
  const control = bindSwitch(el, o);
  return {
    el,
    sync() {
      name.paint();
      control.sync();
    },
  };
}

export function bindSwitch(el: HTMLElement, o: Omit<ToggleOptions, keyof Lead>): Row {
  el.setAttribute('role', 'switch');
  const flip = guard(o.why, () => {
    o.set(!o.get());
    sync();
  });
  el.addEventListener('click', flip);
  function sync() {
    el.setAttribute('aria-checked', String(o.get()));
    paintWhy(el, o.why);
  }
  return { el, sync };
}

export interface SliderRowOptions {
  label: Text;
  icon?: string;
  slider: SliderSpec;
  presets?: readonly SliderPreset[];
  lead?: { icon(): string; click(): void; pressed?(): boolean; tip?: Text };
  why?: Why;
}
export function sliderRow(o: SliderRowOptions): Row {
  const el = make('div', 'f f-row f-slider'),
    s = makeSlider(o);
  let name: { box: HTMLElement; paint(): void };
  let head: HTMLButtonElement | null = null;
  if (o.lead) {
    head = make('button', 'f-label f-lead');
    head.append(icon(o.lead.icon()), make('span', 'f-name'));
    head.addEventListener('click', o.lead.click);
    name = {
      box: head,
      paint() {
        const n = head!.querySelector('.f-name')!,
          s = text(o.label);
        if (n.textContent !== s) n.textContent = s;
        head!.querySelector('use')?.setAttribute('href', '#i-' + o.lead!.icon());
        head!.setAttribute('aria-pressed', String(!!o.lead!.pressed?.()));
        if (o.lead!.tip) setLabel(head!, text(o.lead!.tip));
      },
    };
  } else name = lead(o);
  el.append(name.box, s.range, s.value);
  function sync(): void {
    name.paint();
    s.sync(text(o.label));
    const reason = paintWhy(el, o.why);
    s.range.disabled = s.value.inert = !!reason;
  }
  return { el, sync };
}

export interface ActOptions {
  icon: Text;
  label: Text;
  click(e: MouseEvent): void;
  why?: Why;
  pressed?(): boolean | undefined;
  danger?: boolean;
  keep?: boolean;
  dot?(): boolean;
}
function press(o: ActOptions, cls: string, sync: () => void): HTMLButtonElement {
  const el = make('button', cls + (o.danger ? ' danger' : '') + (o.keep ? ' keep-pop' : ''));
  el.append(icon(text(o.icon)));
  el.addEventListener('click', (e) => {
    guard(o.why, () => o.click(e))();
    queueMicrotask(sync);
  });
  return el;
}
function paintPressed(el: HTMLElement, on: boolean | undefined): void {
  if (on == null) el.removeAttribute('aria-pressed');
  else el.setAttribute('aria-pressed', String(on));
}
export function act(o: ActOptions): Row & { el: HTMLButtonElement } {
  const el = press(o, 'f f-act', sync),
    name = make('span', 'f-name'),
    dot = make('span', 'f-dot');
  el.append(name, dot);
  function sync(): void {
    const s = text(o.label);
    if (name.textContent !== s) name.textContent = s;
    el.setAttribute('aria-label', s);
    paintPressed(el, o.pressed?.());
    dot.hidden = !o.dot?.();
    paintWhy(el, o.why);
  }
  return { el, sync };
}
export function iconAct(o: ActOptions): Row & { el: HTMLButtonElement } {
  const el = press(o, 'cb-btn more-act', sync);
  function sync(): void {
    const s = text(o.label),
      reason = o.why?.();
    setIcon(el, text(o.icon));
    setLabel(el, s);
    if (reason) el.dataset.tip = s + ' · ' + reason;
    el.setAttribute('aria-disabled', String(!!reason));
    paintPressed(el, o.pressed?.());
  }
  return { el, sync };
}

export interface SelectOptions {
  label: Text;
  options(): readonly DropdownOption[];
  get(): string;
  set(v: string): void;
  why?: Why;
  cls?: string;
}
export function picker(o: SelectOptions, trigger: string): Row & { dropdown: Dropdown } {
  const dd = dropdown({
    cls: o.cls,
    trigger,
    pick(v) {
      o.set(v);
      sync();
    },
  });
  dd.button.addEventListener('click', (e) => {
    const reason = o.why?.();
    if (!reason) return;
    e.preventDefault();
    say(reason);
  });
  function sync(): void {
    const options = o.options(),
      value = o.get(),
      reason = o.why?.();
    dd.sync(options, value);
    dd.label(text(o.label) + ' · ' + (reason || (options.find((x) => x.value === value)?.label ?? value)));
    dd.button.setAttribute('aria-disabled', String(!!reason));
  }
  return { el: dd.el, sync, dropdown: dd };
}
export function select(o: SelectOptions): Row {
  const el = make('div', 'f f-row f-select'),
    name = lead(o),
    box = picker(o, 'dial-value');
  el.append(name.box, box.el);
  return {
    el,
    sync() {
      name.paint();
      box.sync();
    },
  };
}

export interface MeterOptions {
  label: Text;
  icon?: string;
  get(): { ratio: number; text: string } | null;
  why?: Why;
}
export function meter(o: MeterOptions): Row {
  const el = make('div', 'f f-row f-meter'),
    name = lead(o),
    track = make('span', 'f-meter-track'),
    fill = make('span', 'f-meter-fill'),
    value = make('span', 'f-meter-value');
  track.append(fill);
  el.setAttribute('role', 'meter');
  el.setAttribute('aria-valuemin', '0');
  el.setAttribute('aria-valuemax', '100');
  el.append(name.box, track, value);
  function sync(): void {
    name.paint();
    el.setAttribute('aria-label', text(o.label));
    const v = o.get(),
      pct = v ? Math.round(Math.min(1, Math.max(0, v.ratio)) * 100) : 0;
    fill.style.width = pct + '%';
    el.dataset.level = pct >= 90 ? 'high' : '';
    value.textContent = v?.text ?? '…';
    if (v) {
      el.setAttribute('aria-valuenow', String(pct));
      el.setAttribute('aria-valuetext', v.text);
    } else {
      el.removeAttribute('aria-valuenow');
      el.removeAttribute('aria-valuetext');
    }
    paintWhy(el, o.why);
  }
  return { el, sync };
}
